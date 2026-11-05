# -*- coding: utf-8 -*-
from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import AccessError, ValidationError


class SgtAlbumMedia(models.Model):
    """A photo or video of a visit. Photo: image field (downscaled to at most 2560px) + image_800 for grids;
    video: original file (stored as an attachment, streamable by range through /web/content)"""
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
    image = fields.Image('Image', max_width=2560, max_height=2560)
    image_800 = fields.Image('Image (Small)', related='image', max_width=800, max_height=800, store=True)
    video_file = fields.Binary('Video File', attachment=True)
    video_filename = fields.Char('Video Filename')
    source_file = fields.Char('Source File', index=True, copy=False,
                              help='Original file path when migrated from the old folder; prevents importing the same file twice.')
    video_preview = fields.Html('Preview', compute='_compute_video_preview', sanitize=False)

    @api.depends('media_type')
    def _compute_video_preview(self):
        # streamed from /web/content (range requests), so playback starts before the whole file is downloaded
        for rec in self:
            rec.video_preview = Markup(
                '<video controls="controls" preload="metadata" playsinline="playsinline" style="display:block;width:100%%;max-height:70vh;background:#000;border-radius:6px" '
                'src="/web/content/sgt.album.media/%d/video_file"></video>') % rec._origin.id if rec.media_type == 'video' and rec._origin.id else False

    @api.depends('person', 'media_type', 'event_id.name')
    def _compute_display_name(self):
        for rec in self:
            kind = 'Video' if rec.media_type == 'video' else 'Photo'
            rec.display_name = ' · '.join(x for x in (kind, rec.person, rec.event_id.name) if x)

    def write(self, vals):
        if 'uploaded_by' in vals and not self.env.su and not self.env.user.has_group('sgt_album_web.group_sgt_album_web_admin'):
            raise AccessError('Only album administrators can change who uploaded a photo / video.')
        return super().write(vals)

    @api.constrains('media_type', 'image', 'video_file')
    def _check_file(self):
        if self.env.context.get('sgt_album_upload'):
            return   # chunked upload (controllers/upload.py): the video attachment is linked right after create
        # bin_size: only read the size, do not load whole video files into memory
        for rec in self.with_context(bin_size=True):
            if rec.media_type == 'photo' and not rec.image:
                raise ValidationError('A photo needs an image file.')
            if rec.media_type == 'video' and not rec.video_file:
                raise ValidationError('A video needs a video file.')
