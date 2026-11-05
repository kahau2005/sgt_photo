# -*- coding: utf-8 -*-
"""Chunked upload of photos / videos into a visit's album (the "Upload" button of the album kanban).

Why: the standard Binary field sends the whole file base64-encoded (+33%) in ONE JSON request, with no progress,
held in memory on both sides, and Odoo refuses requests above 128 MiB, so large phone videos are slow or fail.
Here the browser sends the file in 8 MiB multipart chunks (a few in parallel, retried on error); each chunk is
written to a temporary folder inside the filestore (the one place Odoo is sure to be allowed to write, and on the same disk,
so the finished video is moved, not copied). On "finish" the chunks are joined while hashing, and:
- a video is moved straight into the filestore and linked as the media's video_file attachment
  (never loaded into memory, so files of several GB are fine);
- a photo is read and stored in the image field (downscaled to 2560px by the field).
"""
import base64
import hashlib
import logging
import os
import re
import shutil
import tempfile
import time
from datetime import datetime, timezone

from odoo import http
from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.http import request
from odoo.tools import config

_logger = logging.getLogger(__name__)

CHUNK_MAX = 16 * 1024 * 1024          # a chunk may not be larger than this (the browser sends 8 MiB)
FILE_MAX = 4 * 1024 * 1024 * 1024     # 4 GiB per file
PHOTO_MAX = 60 * 1024 * 1024          # photos are decoded in memory
MAX_CHUNKS = FILE_MAX // (1024 * 1024)
STALE = 24 * 3600                     # unfinished uploads are removed after a day
ID_RE = re.compile(r'^[a-f0-9]{16,64}$')
VIDEO_EXT = {'.mov', '.mp4', '.m4v', '.webm', '.mkv', '.avi', '.3gp'}
PHOTO_EXT = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.heic', '.heif'}
GROUP = 'sgt_album_web.group_sgt_album_web_user'


_ROOTS = {}


def _root():
    """Temporary upload folder: inside the filestore first, else data_dir, else the system temp folder (first writable one)"""
    db = request.env.cr.dbname
    if db not in _ROOTS:
        tried = []
        for path in (os.path.join(request.env['ir.attachment']._filestore(), '.sgt_uploads'),
                     os.path.join(config['data_dir'], 'sgt_album_uploads', db),
                     os.path.join(tempfile.gettempdir(), 'sgt_album_uploads', db)):
            try:
                os.makedirs(path, exist_ok=True)
                probe = os.path.join(path, '.probe-%d' % os.getpid())
                with open(probe, 'wb'):
                    pass
                os.remove(probe)
                _ROOTS[db] = path
                break
            except OSError as e:
                tried.append('%s (%s)' % (path, e.strerror or e))
        else:
            raise UserError('No writable folder for uploads on the server: ' + '; '.join(tried))
    return _ROOTS[db]


def _folder(upload_id):
    if not ID_RE.match(upload_id or ''):
        raise UserError('Invalid upload id.')
    return os.path.join(_root(), '%d-%s' % (request.env.uid, upload_id))


def _cleanup():
    """Remove upload folders that were never finished (closed tab, network loss...)"""
    root, now = _root(), time.time()
    try:
        for name in os.listdir(root):
            path = os.path.join(root, name)
            if os.path.isdir(path) and now - os.path.getmtime(path) > STALE:
                shutil.rmtree(path, ignore_errors=True)
    except OSError:
        pass


def _kind(filename, mimetype):
    ext = os.path.splitext(filename or '')[1].lower()
    if (mimetype or '').startswith('video/') or ext in VIDEO_EXT:
        return 'video'
    if (mimetype or '').startswith('image/') or ext in PHOTO_EXT:
        return 'photo'
    return None


def _int(value, what):
    try:
        return int(value)
    except (TypeError, ValueError):
        raise UserError('Invalid %s.' % what) from None


def _taken_at(last_modified):
    """File time sent by the browser (ms since epoch) → naive UTC datetime, ignored when implausible"""
    try:
        ts = int(last_modified) / 1000.0
    except (TypeError, ValueError):
        return None
    if not 946684800 <= ts <= time.time() + 86400:   # 2000-01-01 … tomorrow
        return None
    return datetime.fromtimestamp(ts, tz=timezone.utc).replace(tzinfo=None)


class SgtAlbumUpload(http.Controller):

    def _check_user(self):
        if not request.env.user.has_group(GROUP):
            raise AccessError('You are not allowed to upload to the photo album.')

    def _reply(self, fn):
        try:
            return request.make_json_response(fn())
        except (UserError, ValidationError, AccessError) as e:
            request.env.cr.rollback()
            return request.make_json_response({'error': str(e.args[0] if e.args else e)}, status=400)
        except Exception as e:
            request.env.cr.rollback()
            _logger.exception('SGT album upload failed')
            return request.make_json_response({'error': 'Server error while saving the file (%s: %s)' % (type(e).__name__, e)}, status=500)

    @http.route('/sgt_album_web/upload/chunk', type='http', auth='user', methods=['POST'])
    def upload_chunk(self, upload_id=None, index=None, chunk=None, **kw):
        def run():
            self._check_user()
            folder, i = _folder(upload_id), _int(index, 'chunk index')
            if not 0 <= i < MAX_CHUNKS or not hasattr(chunk, 'stream'):
                raise UserError('Invalid chunk.')
            os.makedirs(folder, exist_ok=True)
            part = os.path.join(folder, '%06d.part' % i)
            tmp = part + '.tmp'
            # Odoo 19 patches FileStorage.save() to accept only open files (not paths): copy the stream ourselves,
            # stopping as soon as the chunk is larger than allowed
            got = 0
            with open(tmp, 'wb') as out:
                for block in iter(lambda: chunk.stream.read(1024 * 1024), b''):
                    got += len(block)
                    if got > CHUNK_MAX:
                        break
                    out.write(block)
            if got > CHUNK_MAX:
                os.remove(tmp)
                raise UserError('Chunk too large.')
            os.replace(tmp, part)   # atomic: a part file is always complete
            return {'ok': True}
        return self._reply(run)

    @http.route('/sgt_album_web/upload/finish', type='http', auth='user', methods=['POST'])
    def upload_finish(self, upload_id=None, total=None, size=None, filename=None, mimetype=None,
                      event_id=None, last_modified=None, **kw):
        def run():
            self._check_user()
            folder, n, expected = _folder(upload_id), _int(total, 'chunk count'), _int(size, 'file size')
            name = os.path.basename((filename or '').replace('\\', '/'))[:250] or 'file'
            kind = _kind(name, mimetype)
            if not kind:
                raise UserError('%s: only photos and videos can be uploaded.' % name)
            if not 0 < expected <= (PHOTO_MAX if kind == 'photo' else FILE_MAX) or not 0 < n <= MAX_CHUNKS:
                raise UserError('%s: file is empty or too large.' % name)
            event = request.env['sgt.album.event'].browse(_int(event_id, 'visit')).exists()
            if not event:
                raise UserError('This visit no longer exists.')
            event.check_access('read')
            parts = [os.path.join(folder, '%06d.part' % i) for i in range(n)]
            if not all(os.path.isfile(p) for p in parts):
                raise UserError('%s: some parts are missing, please upload it again.' % name)

            # join the chunks into one file while computing its sha1 (the filestore name)
            joined, sha, got = os.path.join(folder, 'file'), hashlib.sha1(), 0
            with open(joined, 'wb') as out:
                for p in parts:
                    with open(p, 'rb') as f:
                        for block in iter(lambda: f.read(1024 * 1024), b''):
                            sha.update(block)
                            out.write(block)
                            got += len(block)
            if got != expected:
                raise UserError('%s: received %d of %d bytes, please upload it again.' % (name, got, expected))

            vals = {'event_id': event.id, 'media_type': kind}
            taken = _taken_at(last_modified)
            if taken:
                vals['taken_at'] = taken
            try:
                if kind == 'photo':
                    with open(joined, 'rb') as f:
                        vals['image'] = base64.b64encode(f.read())
                    vals['source_file'] = name
                    media = request.env['sgt.album.media'].create(vals)
                else:
                    vals['video_filename'] = name
                    media = request.env['sgt.album.media'].with_context(sgt_album_upload=True).create(vals)
                    self._attach_video(media, joined, name, mimetype, sha.hexdigest(), got)
            finally:
                shutil.rmtree(folder, ignore_errors=True)
                _cleanup()
            return {'id': media.id, 'type': kind}
        return self._reply(run)

    def _attach_video(self, media, path, name, mimetype, checksum, size):
        """Link the joined file to media.video_file without reading it into memory: move it into the filestore under
        its sha1 name (as Odoo itself stores files), then create the attachment row pointing to it."""
        Att = request.env['ir.attachment'].sudo()
        mimetype = mimetype if (mimetype or '').startswith('video/') else 'video/quicktime' if name.lower().endswith('.mov') else 'video/mp4'
        vals = {'name': name, 'res_model': media._name, 'res_field': 'video_file', 'res_id': media.id, 'type': 'binary', 'mimetype': mimetype}
        if Att._storage() != 'file':
            with open(path, 'rb') as f:
                Att.create(dict(vals, raw=f.read()))
            return
        fname = checksum[:2] + '/' + checksum
        full = Att._full_path(fname)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        Att._mark_for_gc(fname)   # if the transaction rolls back, the garbage collector removes the orphan file
        if os.path.isfile(full):
            os.remove(path)       # same content already in the filestore
        else:
            shutil.move(path, full)
        att = Att.create(vals)    # create() always resets store_fname / file_size / checksum, so set them directly
        request.env.cr.execute(
            'UPDATE ir_attachment SET store_fname = %s, file_size = %s, checksum = %s, db_datas = NULL WHERE id = %s',
            (fname, size, checksum, att.id))
        att.invalidate_recordset(['store_fname', 'file_size', 'checksum', 'db_datas', 'raw', 'datas'])
        media.invalidate_recordset(['video_file'])
