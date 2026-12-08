# -*- coding: utf-8 -*-
import base64
import hashlib
import json
import logging
import mimetypes
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools.image import image_process

_logger = logging.getLogger(__name__)

PARAM_CLOUD_NAME = 'sgt_album_web.cloudinary_cloud_name'
PARAM_API_KEY = 'sgt_album_web.cloudinary_api_key'
PARAM_API_SECRET = 'sgt_album_web.cloudinary_api_secret'
PARAM_FOLDER = 'sgt_album_web.cloudinary_folder'

PARAM_GEMINI_KEY = 'sgt_album_web.gemini_api_key'
PARAM_GEMINI_MODEL = 'sgt_album_web.gemini_model'
PARAM_AI_PROMPT = 'sgt_album_web.ai_model_prompt'

DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-image'
DEFAULT_AI_PROMPT = (
    'Transform the person in this photo into a high-end professional fashion studio model portrait. '
    'Preserve the exact facial identity, facial features, expression, and likeness of the person. '
    'Dress them in a sleek, modern smart-casual editorial outfit with refined studio lighting, '
    'soft rim light, clean warm neutral backdrop, natural skin texture, crisp 85mm lens bokeh, photorealistic.'
)

CLOUDINARY_CHUNK_SIZE = 20 * 1024 * 1024  # 20 MiB per chunk for large videos
IMAGE_MAX_BYTES = 8 * 1024 * 1024        # Auto-compress images > 8 MiB so they never hit Cloudinary's 10 MB limit


def get_cloudinary_credentials(env):
    """Return Cloudinary credentials configured in Odoo ir.config_parameter."""
    IrConfig = env['ir.config_parameter'].sudo()
    cloud_name = (IrConfig.get_param(PARAM_CLOUD_NAME) or '').strip()
    api_key = (IrConfig.get_param(PARAM_API_KEY) or '').strip()
    api_secret = (IrConfig.get_param(PARAM_API_SECRET) or '').strip()
    folder = (IrConfig.get_param(PARAM_FOLDER) or 'sgt_album').strip().strip('/')
    return {
        'cloud_name': cloud_name,
        'api_key': api_key,
        'api_secret': api_secret,
        'folder': folder or 'sgt_album',
        'enabled': bool(cloud_name and api_key and api_secret),
    }


def get_ai_credentials(env):
    """Return Google Gemini AI credentials and model prompt configured in Odoo ir.config_parameter."""
    IrConfig = env['ir.config_parameter'].sudo()
    api_key = (IrConfig.get_param(PARAM_GEMINI_KEY) or '').strip()
    model = (IrConfig.get_param(PARAM_GEMINI_MODEL) or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    prompt = (IrConfig.get_param(PARAM_AI_PROMPT) or '').strip() or DEFAULT_AI_PROMPT
    return {
        'api_key': api_key,
        'model': model,
        'prompt': prompt,
        'enabled': bool(api_key and prompt),
    }


def require_cloudinary_credentials(env):
    creds = get_cloudinary_credentials(env)
    if not creds['enabled']:
        raise UserError(
            'Chưa cấu hình Cloudinary trong Odoo. '
            'Vui lòng vào Photo Album › Configuration › Cloudinary để nhập Cloud Name, API Key và API Secret.'
        )
    return creds


def cloudinary_sign(params, api_secret):
    """Compute SHA-1 signature for Cloudinary API requests."""
    parts = [f"{k}={v}" for k, v in sorted(params.items()) if v is not None and v != '']
    to_sign = '&'.join(parts) + api_secret
    return hashlib.sha1(to_sign.encode('utf-8')).hexdigest()


def transform_url(url, transform, force_ext=None):
    """Insert a Cloudinary transformation string after /upload/ in a secure_url."""
    if not url or '/upload/' not in url:
        return url or False
    out = url.replace('/upload/', f'/upload/{transform}/', 1) if transform else url
    if force_ext:
        out = re.sub(r'\.[a-zA-Z0-9]+(\?.*)?$', f'.{force_ext}\\1', out)
    return out


def _encode_multipart(fields_dict, file_field, filename, file_bytes, content_type):
    boundary = '----SgtCloudinaryBoundary' + uuid.uuid4().hex
    lines = []
    for k, v in fields_dict.items():
        if v is None or v == '':
            continue
        lines.append(f'--{boundary}\r\n'.encode('utf-8'))
        lines.append(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode('utf-8'))
        lines.append(f'{v}\r\n'.encode('utf-8'))
    lines.append(f'--{boundary}\r\n'.encode('utf-8'))
    safe_name = (filename or 'file').replace('"', '_')
    lines.append(
        f'Content-Disposition: form-data; name="{file_field}"; filename="{safe_name}"\r\n'.encode('utf-8')
    )
    lines.append(f'Content-Type: {content_type}\r\n\r\n'.encode('utf-8'))
    prefix = b''.join(lines)
    suffix = f'\r\n--{boundary}--\r\n'.encode('utf-8')
    return boundary, prefix + file_bytes + suffix


def _format_cloudinary_http_error(code, raw):
    try:
        err_msg = json.loads(raw).get('error', {}).get('message') or raw
    except Exception:
        err_msg = raw or f'HTTP {code}'

    m = re.search(r'File size too large\.\s*Got\s*(\d+)\.\s*Maximum is\s*(\d+)', err_msg, re.I)
    if m:
        got_mb = int(m.group(1)) / (1024 * 1024)
        max_mb = int(m.group(2)) / (1024 * 1024)
        return (
            f'Tệp vượt quá dung lượng tối đa của gói Cloudinary '
            f'(tệp nặng {got_mb:.1f} MB, giới hạn gói hiện tại {max_mb:.0f} MB). '
            f'Vui lòng chọn tệp nhẹ hơn hoặc nâng cấp gói Cloudinary.'
        )
    if code in (401, 403) or re.search(r'Invalid api_key|Invalid signature|cloud_name is disabled|Unknown API key', err_msg, re.I):
        return (
            f'Xác thực Cloudinary thất bại ({err_msg}). '
            f'Vui lòng kiểm tra lại Cloud Name, API Key và API Secret trong Photo Album › Configuration › Cloudinary.'
        )
    if code == 404 or re.search(r'cloud_name.*not found', err_msg, re.I):
        return (
            f'Không tìm thấy Cloud Name trên Cloudinary ({err_msg}). '
            f'Vui lòng kiểm tra lại Cloud Name trong Photo Album › Configuration › Cloudinary.'
        )
    if code in (420, 429) or re.search(r'rate limit|quota|plan limit', err_msg, re.I):
        return f'Tài khoản Cloudinary đã chạm giới hạn băng thông / dung lượng lưu trữ ({err_msg}).'
    if re.search(r'Invalid image|Invalid video|Unsupported video|corrupt|empty', err_msg, re.I):
        return f'Định dạng tệp ảnh/video không hợp lệ hoặc tệp bị hỏng ({err_msg}).'
    return f'Lỗi tải lên Cloudinary (HTTP {code}): {err_msg}'


def _post_multipart(url, fields_dict, filename, file_bytes, content_type, extra_headers=None, timeout=300, retries=3):
    boundary, body = _encode_multipart(fields_dict, 'file', filename, file_bytes, content_type)
    headers = {
        'Content-Type': f'multipart/form-data; boundary={boundary}',
        'Content-Length': str(len(body)),
        'User-Agent': 'SgtAlbumOdoo/19.0',
    }
    if extra_headers:
        headers.update(extra_headers)
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, data=body, headers=headers, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            raw = e.read().decode('utf-8', errors='replace')
            # Retry only on 5xx server errors or 408 timeout
            if e.code in (408, 500, 502, 503, 504) and attempt < retries:
                time.sleep(1.5 * attempt)
                continue
            raise UserError(_format_cloudinary_http_error(e.code, raw))
        except Exception as e:
            if attempt < retries:
                time.sleep(1.5 * attempt)
                continue
            raise UserError(f'Không kết nối được tới Cloudinary sau {retries} lần thử: {e}')


def upload_bytes(env, raw_bytes, filename='file', resource_type='image', subfolder='', max_dim=2560):
    """Upload raw bytes (or base64 string/bytes) to Cloudinary and return metadata."""
    if isinstance(raw_bytes, str):
        raw_bytes = base64.b64decode(raw_bytes)
    elif isinstance(raw_bytes, (bytes, bytearray)):
        # Check if raw_bytes is base64-encoded ASCII (as Odoo Binary fields pass in vals)
        try:
            if raw_bytes[:4] not in (b'\xff\xd8\xff\xe0', b'\xff\xd8\xff\xe1', b'\xff\xd8\xff\xdb', b'\x89PNG', b'RIFF', b'GIF8', b'\x1aE\xdf\xa3') and b'ftyp' not in raw_bytes[:16]:
                decoded = base64.b64decode(raw_bytes, validate=True)
                if decoded:
                    raw_bytes = decoded
        except Exception:
            pass

    if resource_type == 'image' and raw_bytes:
        try:
            is_png_or_sticker = (subfolder == 'stickers') or raw_bytes[:8] == b'\x89PNG\r\n\x1a\n' or (raw_bytes[:4] == b'RIFF' and raw_bytes[8:12] == b'WEBP')
            out_fmt = None if (is_png_or_sticker and len(raw_bytes) <= IMAGE_MAX_BYTES) else 'JPEG'
            raw_bytes = image_process(
                raw_bytes,
                size=(max_dim, max_dim),
                quality=88 if len(raw_bytes) <= IMAGE_MAX_BYTES else 82,
                output_format=out_fmt,
            )
            if len(raw_bytes) > IMAGE_MAX_BYTES:
                raw_bytes = image_process(raw_bytes, size=(2048, 2048), quality=78, output_format='JPEG')
        except Exception as e:
            _logger.debug('Could not pre-compress image before Cloudinary upload: %s', e)

    creds = require_cloudinary_credentials(env)
    folder = '/'.join(x.strip('/') for x in (creds['folder'], subfolder) if x and x.strip('/'))
    timestamp = str(int(time.time()))
    sign_params = {'folder': folder, 'timestamp': timestamp}
    signature = cloudinary_sign(sign_params, creds['api_secret'])
    form_fields = {
        'api_key': creds['api_key'],
        'timestamp': timestamp,
        'folder': folder,
        'signature': signature,
    }
    ctype = mimetypes.guess_type(filename or '')[0] or (
        'video/mp4' if resource_type == 'video' else 'image/jpeg'
    )
    endpoint = f"https://api.cloudinary.com/v1_1/{creds['cloud_name']}/{resource_type}/upload"
    total_size = len(raw_bytes)
    if total_size <= CLOUDINARY_CHUNK_SIZE:
        res = _post_multipart(endpoint, form_fields, filename, raw_bytes, ctype)
    else:
        unique_upload_id = uuid.uuid4().hex
        res = {}
        for offset in range(0, total_size, CLOUDINARY_CHUNK_SIZE):
            chunk = raw_bytes[offset:offset + CLOUDINARY_CHUNK_SIZE]
            end_byte = offset + len(chunk) - 1
            headers = {
                'X-Unique-Upload-Id': unique_upload_id,
                'Content-Range': f'bytes {offset}-{end_byte}/{total_size}',
            }
            res = _post_multipart(endpoint, form_fields, filename, chunk, ctype, extra_headers=headers, timeout=600)
    return {
        'url': res.get('secure_url') or res.get('url'),
        'public_id': res.get('public_id'),
        'width': int(res.get('width') or 0),
        'height': int(res.get('height') or 0),
        'bytes': int(res.get('bytes') or total_size),
        'format': res.get('format') or '',
    }


def upload_file_path(env, filepath, filename='file', resource_type='image', subfolder=''):
    """Upload a local file path to Cloudinary, using 20 MiB chunked upload for large files."""
    total_size = os.path.getsize(filepath)
    if total_size <= CLOUDINARY_CHUNK_SIZE:
        with open(filepath, 'rb') as f:
            return upload_bytes(env, f.read(), filename=filename, resource_type=resource_type, subfolder=subfolder)

    creds = require_cloudinary_credentials(env)
    folder = '/'.join(x.strip('/') for x in (creds['folder'], subfolder) if x and x.strip('/'))
    timestamp = str(int(time.time()))
    sign_params = {'folder': folder, 'timestamp': timestamp}
    signature = cloudinary_sign(sign_params, creds['api_secret'])
    form_fields = {
        'api_key': creds['api_key'],
        'timestamp': timestamp,
        'folder': folder,
        'signature': signature,
    }
    ctype = mimetypes.guess_type(filename or '')[0] or (
        'video/mp4' if resource_type == 'video' else 'image/jpeg'
    )
    endpoint = f"https://api.cloudinary.com/v1_1/{creds['cloud_name']}/{resource_type}/upload"
    unique_upload_id = uuid.uuid4().hex
    res = {}
    offset = 0
    with open(filepath, 'rb') as f:
        while offset < total_size:
            chunk = f.read(CLOUDINARY_CHUNK_SIZE)
            if not chunk:
                break
            end_byte = offset + len(chunk) - 1
            headers = {
                'X-Unique-Upload-Id': unique_upload_id,
                'Content-Range': f'bytes {offset}-{end_byte}/{total_size}',
            }
            res = _post_multipart(endpoint, form_fields, filename, chunk, ctype, extra_headers=headers, timeout=600)
            offset += len(chunk)

    return {
        'url': res.get('secure_url') or res.get('url'),
        'public_id': res.get('public_id'),
        'width': int(res.get('width') or 0),
        'height': int(res.get('height') or 0),
        'bytes': int(res.get('bytes') or total_size),
        'format': res.get('format') or '',
    }


def destroy_asset(env, public_id, resource_type='image'):
    """Delete an asset from Cloudinary by public_id (best-effort)."""
    if not public_id:
        return False
    creds = get_cloudinary_credentials(env)
    if not creds['enabled']:
        return False
    timestamp = str(int(time.time()))
    sign_params = {'public_id': public_id, 'timestamp': timestamp}
    signature = cloudinary_sign(sign_params, creds['api_secret'])
    data = urllib.parse.urlencode({
        'public_id': public_id,
        'api_key': creds['api_key'],
        'timestamp': timestamp,
        'signature': signature,
    }).encode('utf-8')
    endpoint = f"https://api.cloudinary.com/v1_1/{creds['cloud_name']}/{resource_type}/destroy"
    req = urllib.request.Request(endpoint, data=data, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read().decode('utf-8'))
            return result.get('result') == 'ok'
    except Exception as e:
        _logger.warning('Failed to destroy Cloudinary asset %s (%s): %s', public_id, resource_type, e)
        return False


class SgtAlbumConfig(models.TransientModel):
    """Configuration window for Cloudinary storage & AI Model Studio in Photo Album app."""
    _name = 'sgt.album.config'
    _description = 'SGT Album Cloudinary & AI Configuration'

    cloudinary_cloud_name = fields.Char(
        string='Cloud Name',
        help='Tên Cloud của tài khoản Cloudinary (ví dụ: dxyz12345).'
    )
    cloudinary_api_key = fields.Char(
        string='API Key',
        help='API Key do Cloudinary cấp trong Dashboard › Settings › API Keys.'
    )
    cloudinary_api_secret = fields.Char(
        string='API Secret',
        help='API Secret dùng để ký xác thực khi tải hoặc xóa ảnh/video trên Cloudinary.'
    )
    cloudinary_folder = fields.Char(
        string='Cloudinary Folder', default='sgt_album',
        help='Thư mục gốc trên Cloudinary để lưu trữ ảnh và video (mặc định: sgt_album).'
    )

    gemini_api_key = fields.Char(
        string='Gemini API Key',
        help='API Key từ Google AI Studio (aistudio.google.com) dùng để tạo ảnh AI Model trong Gallery cá nhân.'
    )
    gemini_model = fields.Char(
        string='Gemini Image Model', default=DEFAULT_GEMINI_MODEL,
        help='Tên model tạo ảnh của Google Gemini (mặc định: gemini-2.5-flash-image).'
    )
    ai_model_prompt = fields.Text(
        string='AI Model Prompt', default=DEFAULT_AI_PROMPT,
        help='Prompt có sẵn dùng để AI biến ảnh chụp của người dùng trong Gallery cá nhân thành ảnh Model.'
    )

    @api.model
    def default_get(self, fields_list):
        res = super().default_get(fields_list)
        creds = get_cloudinary_credentials(self.env)
        ai = get_ai_credentials(self.env)
        if 'cloudinary_cloud_name' in fields_list:
            res['cloudinary_cloud_name'] = creds['cloud_name']
        if 'cloudinary_api_key' in fields_list:
            res['cloudinary_api_key'] = creds['api_key']
        if 'cloudinary_api_secret' in fields_list:
            res['cloudinary_api_secret'] = creds['api_secret']
        if 'cloudinary_folder' in fields_list:
            res['cloudinary_folder'] = creds['folder']
        if 'gemini_api_key' in fields_list:
            res['gemini_api_key'] = ai['api_key']
        if 'gemini_model' in fields_list:
            res['gemini_model'] = ai['model']
        if 'ai_model_prompt' in fields_list:
            res['ai_model_prompt'] = ai['prompt']
        return res

    def _check_admin(self):
        if not self.env.su and not self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin'):
            raise AccessError('Chỉ Quản trị viên Album mới được phép thay đổi cấu hình.')

    def _save_to_params(self):
        self.ensure_one()
        self._check_admin()
        IrConfig = self.env['ir.config_parameter'].sudo()
        IrConfig.set_param(PARAM_CLOUD_NAME, (self.cloudinary_cloud_name or '').strip())
        IrConfig.set_param(PARAM_API_KEY, (self.cloudinary_api_key or '').strip())
        IrConfig.set_param(PARAM_API_SECRET, (self.cloudinary_api_secret or '').strip())
        IrConfig.set_param(PARAM_FOLDER, (self.cloudinary_folder or 'sgt_album').strip().strip('/') or 'sgt_album')
        IrConfig.set_param(PARAM_GEMINI_KEY, (self.gemini_api_key or '').strip())
        IrConfig.set_param(PARAM_GEMINI_MODEL, (self.gemini_model or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL)
        IrConfig.set_param(PARAM_AI_PROMPT, (self.ai_model_prompt or '').strip() or DEFAULT_AI_PROMPT)

    def action_save(self):
        self._save_to_params()
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': 'Đã lưu cấu hình Cloudinary & AI Model',
                'message': 'Thông tin lưu trữ Cloudinary và Prompt tạo ảnh AI Model đã được cập nhật.',
                'type': 'success',
                'sticky': False,
                'next': {'type': 'ir.actions.act_window_close'},
            },
        }

    def action_test_gemini(self):
        self._save_to_params()
        ai = get_ai_credentials(self.env)
        if not ai['api_key']:
            raise UserError('Vui lòng nhập Gemini API Key trước khi kiểm tra kết nối.')
        model_name = urllib.parse.quote(ai['model'], safe='')
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}"
        req = urllib.request.Request(
            url,
            headers={'x-goog-api-key': ai['api_key'], 'User-Agent': 'SgtAlbumOdoo/19.0'},
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                disp = data.get('displayName') or data.get('name') or ai['model']
        except urllib.error.HTTPError as e:
            raw = e.read().decode('utf-8', errors='replace')
            raise UserError(f'Kết nối Gemini AI thất bại (HTTP {e.code}): Kiểm tra lại API Key hoặc tên Model ({raw[:180]}).')
        except Exception as e:
            raise UserError(f'Không thể kết nối tới Google Gemini API: {e}')

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': 'Kết nối Gemini AI thành công!',
                'message': f"Đã xác thực thành công với model '{disp}'. Sẵn sàng tạo ảnh Model trong Gallery cá nhân.",
                'type': 'success',
                'sticky': False,
            },
        }

    def action_test_connection(self):
        self._save_to_params()
        creds = require_cloudinary_credentials(self.env)
        url = f"https://api.cloudinary.com/v1_1/{creds['cloud_name']}/ping"
        token = base64.b64encode(f"{creds['api_key']}:{creds['api_secret']}".encode('utf-8')).decode('ascii')
        req = urllib.request.Request(url, headers={'Authorization': f'Basic {token}', 'User-Agent': 'SgtAlbumOdoo/19.0'})
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                if data.get('status') != 'ok':
                    raise UserError(f'Cloudinary phản hồi không hợp lệ: {data}')
        except urllib.error.HTTPError as e:
            raise UserError(f'Kết nối Cloudinary thất bại (HTTP {e.code}): Sai Cloud Name, API Key hoặc API Secret.')
        except UserError:
            raise
        except Exception as e:
            raise UserError(f'Không thể kết nối tới Cloudinary: {e}')

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': 'Kết nối Cloudinary thành công!',
                'message': f"Đã xác thực thành công với Cloud '{creds['cloud_name']}' (thư mục: {creds['folder']}).",
                'type': 'success',
                'sticky': False,
            },
        }

    def action_migrate_existing(self):
        """Migrate any existing binary photos/videos in Odoo DB/filestore to Cloudinary and clear local binaries."""
        self._save_to_params()
        require_cloudinary_credentials(self.env)
        migrated = 0
        Att = self.env['ir.attachment'].sudo()

        # 1. Event covers & group photos
        for ev in self.env['sgt.album.event'].with_context(active_test=False).search([]):
            vals = {}
            if ev.cover_image and not ev.cover_url:
                info = upload_bytes(self.env, ev.cover_image, filename=f'cover-{ev.slug or ev.id}.jpg', resource_type='image', subfolder='covers')
                vals.update({
                    'cover_url': info['url'],
                    'cover_public_id': info['public_id'],
                    'cover_width': info['width'],
                    'cover_height': info['height'],
                    'cover_image': False,
                })
                migrated += 1
            if ev.group_photo and not ev.group_photo_url:
                info = upload_bytes(self.env, ev.group_photo, filename=f'group-{ev.slug or ev.id}.jpg', resource_type='image', subfolder='groups')
                vals.update({
                    'group_photo_url': info['url'],
                    'group_photo_public_id': info['public_id'],
                    'group_photo_width': info['width'],
                    'group_photo_height': info['height'],
                    'group_photo': False,
                })
                migrated += 1
            if vals:
                ev.with_context(skip_cloudinary_intercept=True).write(vals)

        # 2. Event items posters
        for it in self.env['sgt.album.event.item'].search([]):
            if it.poster and not it.poster_url:
                info = upload_bytes(self.env, it.poster, filename=f'poster-{it.id}.jpg', resource_type='image', subfolder='posters')
                it.with_context(skip_cloudinary_intercept=True).write({
                    'poster_url': info['url'],
                    'poster_public_id': info['public_id'],
                    'poster_width': info['width'],
                    'poster_height': info['height'],
                    'poster': False,
                })
                migrated += 1

        # 3. Media photos & videos
        for m in self.env['sgt.album.media'].search([('cloudinary_url', '=', False)]):
            sub = m.event_id.slug or str(m.event_id.id)
            if m.media_type == 'photo' and m.image:
                info = upload_bytes(self.env, m.image, filename=m.source_file or f'photo-{m.id}.jpg', resource_type='image', subfolder=sub)
                m.with_context(skip_cloudinary_intercept=True).write({
                    'cloudinary_url': info['url'],
                    'cloudinary_public_id': info['public_id'],
                    'width': info['width'],
                    'height': info['height'],
                    'image': False,
                })
                migrated += 1
            elif m.media_type == 'video':
                att = Att.search([('res_model', '=', 'sgt.album.media'), ('res_field', '=', 'video_file'), ('res_id', '=', m.id)], limit=1)
                if att:
                    fname = m.video_filename or att.name or f'video-{m.id}.mp4'
                    if att.store_fname:
                        full = att._full_path(att.store_fname)
                        if os.path.isfile(full):
                            info = upload_file_path(self.env, full, filename=fname, resource_type='video', subfolder=sub)
                        else:
                            continue
                    elif att.raw:
                        info = upload_bytes(self.env, att.raw, filename=fname, resource_type='video', subfolder=sub)
                    else:
                        continue
                    m.with_context(skip_cloudinary_intercept=True).write({
                        'cloudinary_url': info['url'],
                        'cloudinary_public_id': info['public_id'],
                        'width': info['width'],
                        'height': info['height'],
                        'video_file': False,
                    })
                    att.unlink()
                    migrated += 1

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': 'Hoàn tất chuyển dữ liệu lên Cloudinary',
                'message': f'Đã chuyển {migrated} tệp ảnh/video lên Cloudinary và giải phóng khỏi database.',
                'type': 'success',
                'sticky': False,
            },
        }

    @api.model
    def get_cloudinary_config(self):
        """RPC method for the web server's technical account to retrieve Cloudinary credentials managed by Odoo."""
        if not self.env.su and not (
            self.env.user.has_group('sgt_album_web.group_sgt_album_web_user')
            or self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin')
        ):
            raise AccessError('Bạn không có quyền truy cập cấu hình SGT Album Web.')
        return get_cloudinary_credentials(self.env)

    @api.model
    def get_ai_config(self):
        """RPC method for the web server's technical admin account to retrieve Gemini API key & prompt."""
        if not self.env.su and not self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin'):
            raise AccessError('Chỉ tài khoản quản trị kỹ thuật mới có quyền đọc cấu hình AI Model.')
        return get_ai_credentials(self.env)

    @api.model
    def set_ai_config(self, vals):
        """RPC method for album administrators to update Gemini API key, model & prompt in ir.config_parameter."""
        if not self.env.su and not self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin'):
            raise AccessError('Chỉ Quản trị viên Album mới được phép thay đổi cấu hình AI Model.')
        IrConfig = self.env['ir.config_parameter'].sudo()
        if isinstance(vals, dict):
            if 'api_key' in vals and vals['api_key'] is not None:
                IrConfig.set_param(PARAM_GEMINI_KEY, str(vals['api_key']).strip())
            if 'model' in vals:
                IrConfig.set_param(PARAM_GEMINI_MODEL, str(vals['model'] or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL)
            if 'prompt' in vals:
                IrConfig.set_param(PARAM_AI_PROMPT, str(vals['prompt'] or DEFAULT_AI_PROMPT).strip() or DEFAULT_AI_PROMPT)
        return get_ai_credentials(self.env)

