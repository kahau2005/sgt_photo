# -*- coding: utf-8 -*-
from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import AccessError, ValidationError

from .sgt_album_cloudinary import destroy_asset, transform_url, upload_bytes


class SgtAlbumMedia(models.Model):
    """A photo or video of a visit, stored on Cloudinary (no binary data kept in Odoo DB/filestore)."""
    _name = 'sgt.album.media'
    _description = 'Album Photo / Video'
    _order = 'taken_at desc, id desc'

    event_id = fields.Many2one('sgt.album.event', string='Visit', required=True, ondelete='cascade', index=True)
    media_type = fields.Selection([('photo', 'Photo'), ('video', 'Video')], string='Type', required=True, default='photo', index=True)
    person = fields.Char('Person', index=True, help='Staff member in the photo (used to filter by person); leave empty for general event photos.')
    department = fields.Char('Department')
    caption = fields.Char('Caption')
    uploaded_by = fields.Many2one('res.users', string='Uploaded By', index=True, ondelete='set null',
                                  default=lambda self: self.env.user,
                                  help='Who posted this photo / video: the Odoo user logged in on the web album (photo booth share) '
                                       'or in Odoo. Only administrators can change it.')
    taken_at = fields.Datetime('Taken At', default=fields.Datetime.now, index=True)

    # Cloudinary storage fields (primary storage)
    cloudinary_url = fields.Char('Cloudinary URL', copy=False)
    cloudinary_thumb_url = fields.Char('Thumbnail URL', compute='_compute_cloudinary_thumb', store=True)
    cloudinary_public_id = fields.Char('Cloudinary Public ID', index=True, copy=False)
    width = fields.Integer('Width')
    height = fields.Integer('Height')

    # Input / legacy fields (automatically uploaded to Cloudinary and cleared to False so DB stays clean)
    image = fields.Image('Upload Photo', max_width=2560, max_height=2560)
    image_800 = fields.Image('Image (Small)', related='image', max_width=800, max_height=800, store=True)
    video_file = fields.Binary('Upload Video', attachment=True)
    video_filename = fields.Char('Video Filename')
    source_file = fields.Char('Source File', index=True, copy=False,
                              help='Original file path when migrated from the old folder; prevents importing the same file twice.')
    image_preview = fields.Html('Photo Preview', compute='_compute_media_preview', sanitize=False)
    video_preview = fields.Html('Video Preview', compute='_compute_media_preview', sanitize=False)

    @api.depends('media_type', 'cloudinary_url')
    def _compute_cloudinary_thumb(self):
        for rec in self:
            if not rec.cloudinary_url:
                rec.cloudinary_thumb_url = False
            elif rec.media_type == 'video':
                rec.cloudinary_thumb_url = transform_url(
                    rec.cloudinary_url, 'so_auto,c_limit,w_800,h_800,f_jpg,q_auto', force_ext='jpg'
                )
            else:
                rec.cloudinary_thumb_url = transform_url(
                    rec.cloudinary_url, 'c_limit,w_800,h_800,f_auto,q_auto'
                )

    @api.depends('media_type', 'cloudinary_url', 'cloudinary_thumb_url')
    def _compute_media_preview(self):
        for rec in self:
            rec.image_preview = False
            rec.video_preview = False
            if rec.media_type == 'photo' and rec.cloudinary_url:
                rec.image_preview = Markup(
                    '<a href="%s" target="_blank" rel="noopener">'
                    '<img src="%s" style="display:block;max-width:100%%;max-height:60vh;border-radius:6px;object-fit:contain"/>'
                    '</a>'
                ) % (rec.cloudinary_url, rec.cloudinary_thumb_url or rec.cloudinary_url)
            elif rec.media_type == 'video':
                src = rec.cloudinary_url or (
                    '/web/content/sgt.album.media/%d/video_file' % rec._origin.id if rec._origin.id else ''
                )
                if src and '/upload/' in src:
                    src = transform_url(src, 'f_mp4,vc_auto,q_auto', force_ext='mp4')
                if src:
                    rec.video_preview = Markup(
                        '<video controls="controls" preload="metadata" playsinline="playsinline" '
                        'style="display:block;width:100%%;max-height:70vh;background:#000;border-radius:6px" '
                        'src="%s"></video>'
                    ) % src

    @api.depends('person', 'media_type', 'event_id.name')
    def _compute_display_name(self):
        for rec in self:
            kind = 'Video' if rec.media_type == 'video' else 'Photo'
            rec.display_name = ' · '.join(x for x in (kind, rec.person, rec.event_id.name) if x)

    def _upload_vals_to_cloudinary(self, vals, event_id=None, old_public_id=None, old_media_type=None):
        """If binary image or video_file is present in vals, upload to Cloudinary and strip the binary from vals."""
        if self.env.context.get('skip_cloudinary_intercept'):
            return vals
        vals = dict(vals)
        mtype = vals.get('media_type') or old_media_type or 'photo'
        subfolder = ''
        if event_id:
            ev = self.env['sgt.album.event'].browse(event_id).exists()
            subfolder = (ev.slug or str(ev.id)) if ev else ''

        if mtype == 'photo' and vals.get('image') and not vals.get('cloudinary_url'):
            if old_public_id:
                destroy_asset(self.env, old_public_id, 'video' if old_media_type == 'video' else 'image')
            fname = vals.get('source_file') or 'photo.jpg'
            info = upload_bytes(self.env, vals['image'], filename=fname, resource_type='image', subfolder=subfolder)
            vals.update({
                'cloudinary_url': info['url'],
                'cloudinary_public_id': info['public_id'],
                'width': info['width'],
                'height': info['height'],
                'image': False,
            })
        elif mtype == 'video' and vals.get('video_file') and not vals.get('cloudinary_url'):
            if old_public_id:
                destroy_asset(self.env, old_public_id, 'video' if old_media_type == 'video' else 'image')
            fname = vals.get('video_filename') or vals.get('source_file') or 'video.mp4'
            info = upload_bytes(self.env, vals['video_file'], filename=fname, resource_type='video', subfolder=subfolder)
            vals.update({
                'cloudinary_url': info['url'],
                'cloudinary_public_id': info['public_id'],
                'width': info['width'],
                'height': info['height'],
                'video_file': False,
            })
        return vals

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.context.get('skip_cloudinary_intercept'):
            vals_list = [
                self._upload_vals_to_cloudinary(vals, event_id=vals.get('event_id'))
                for vals in vals_list
            ]
        return super().create(vals_list)

    def write(self, vals):
        if 'uploaded_by' in vals and not self.env.su and not self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin'):
            raise AccessError('Only album administrators can change who uploaded a photo / video.')
        if not self.env.context.get('skip_cloudinary_intercept') and (vals.get('image') or vals.get('video_file')):
            for rec in self:
                rec_vals = rec._upload_vals_to_cloudinary(
                    vals,
                    event_id=vals.get('event_id') or rec.event_id.id,
                    old_public_id=rec.cloudinary_public_id,
                    old_media_type=rec.media_type,
                )
                super(SgtAlbumMedia, rec).write(rec_vals)
            return True
        return super().write(vals)

    def unlink(self):
        to_destroy = [
            (rec.cloudinary_public_id, 'video' if rec.media_type == 'video' else 'image')
            for rec in self
            if rec.cloudinary_public_id
        ]
        res = super().unlink()
        for pid, rtype in to_destroy:
            destroy_asset(self.env, pid, rtype)
        return res

    @api.constrains('media_type', 'image', 'video_file', 'cloudinary_url')
    def _check_file(self):
        if self.env.context.get('sgt_album_upload'):
            return
        for rec in self.with_context(bin_size=True):
            if rec.media_type == 'photo' and not (rec.cloudinary_url or rec.image):
                raise ValidationError('A photo needs an image file.')
            if rec.media_type == 'video' and not (rec.cloudinary_url or rec.video_file):
                raise ValidationError('A video needs a video file.')
