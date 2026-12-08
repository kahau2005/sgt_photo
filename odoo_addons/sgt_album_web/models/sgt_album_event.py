# -*- coding: utf-8 -*-
import re
import unicodedata
from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from .sgt_album_cloudinary import destroy_asset, transform_url, upload_bytes


def slugify_vi(text):
    """'Hội chợ Đà Lạt' → 'hoi-cho-da-lat': strip Vietnamese accents, keep only a-z, 0-9 and dashes (same as the web's Node server)"""
    text = (text or '').replace('đ', 'd').replace('Đ', 'D')
    text = unicodedata.normalize('NFD', text)
    text = ''.join(c for c in text if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', '-', text).strip('-')[:60]


class SgtAlbumEvent(models.Model):
    """An event visit: one date and time, possibly covering several events (sgt.album.event.item);
    photos and videos belong to the whole visit"""
    _name = 'sgt.album.event'
    _description = 'Event Visit'
    _inherit = ['mail.thread']
    _order = 'date_start desc, id desc'

    name = fields.Char('Visit Name', required=True, tracking=True)
    slug = fields.Char(
        'Web Slug', copy=False, index=True, tracking=True,
        help='Album URL on the web: /su-kien/<slug>. Leave empty on creation to generate it from the name and year.')
    date_start = fields.Date('Start Date', required=True, tracking=True)
    date_end = fields.Date('End Date', tracking=True, help='Leave empty for a one-day visit.')
    time_start = fields.Float('Start Time', default=8.0, tracking=True, help='Vietnam time; the countdown on the web counts down to it.')
    time_end = fields.Float('End Time')
    week = fields.Integer('Week', compute='_compute_week', store=True, readonly=False, help='ISO week of the start date.')
    hall_ids = fields.Many2many('sgt.album.hall', 'sgt_album_event_hall_rel', 'event_id', 'hall_id', string='Halls')
    organizer = fields.Char('Organizer')
    description = fields.Text('Description')

    # Cloudinary fields for cover image & group photo
    cover_url = fields.Char('Cover Cloudinary URL', copy=False)
    cover_thumb_url = fields.Char('Cover Thumbnail URL', compute='_compute_cloudinary_thumbs', store=True)
    cover_public_id = fields.Char('Cover Public ID', copy=False)
    cover_width = fields.Integer('Cover Width')
    cover_height = fields.Integer('Cover Height')
    cover_preview = fields.Html('Cover Preview', compute='_compute_event_previews', sanitize=False)

    group_photo_url = fields.Char('Group Photo Cloudinary URL', copy=False)
    group_photo_thumb_url = fields.Char('Group Photo Thumbnail URL', compute='_compute_cloudinary_thumbs', store=True)
    group_photo_public_id = fields.Char('Group Photo Public ID', copy=False)
    group_photo_width = fields.Integer('Group Photo Width')
    group_photo_height = fields.Integer('Group Photo Height')
    group_photo_preview = fields.Html('Group Photo Preview', compute='_compute_event_previews', sanitize=False)

    # Input / legacy binary fields (uploaded to Cloudinary and cleared to False)
    cover_image = fields.Image('Upload Cover Image (Poster)', max_width=2400, max_height=2400)
    cover_image_900 = fields.Image('Cover Image (Small)', related='cover_image', max_width=900, max_height=900, store=True)
    group_photo = fields.Image('Upload Group Photo', max_width=2000, max_height=2000)
    group_photo_900 = fields.Image('Group Photo (Small)', related='group_photo', max_width=900, max_height=900, store=True)

    item_ids = fields.One2many('sgt.album.event.item', 'event_id', string='Events', copy=True)
    media_ids = fields.One2many('sgt.album.media', 'event_id', string='Photos & Videos')
    photo_count = fields.Integer('Photos', compute='_compute_counts', store=True)
    video_count = fields.Integer('Videos', compute='_compute_counts', store=True)
    active = fields.Boolean('Active', default=True, tracking=True)

    _slug_uniq = models.Constraint('UNIQUE(slug)', 'This web slug is already used by another visit.')

    @api.depends('date_start', 'name', 'slug')
    def _compute_week(self):
        for rec in self:
            m = re.search(r'(?:tuần|tuan)[\s\-_]*(\d{1,2})\b', (rec.name or '') + ' ' + (rec.slug or ''), re.I)
            w_name = int(m.group(1)) if m and 1 <= int(m.group(1)) <= 53 else 0
            rec.week = w_name or (rec.date_start.isocalendar()[1] if rec.date_start else 0)

    @api.depends('cover_url', 'group_photo_url')
    def _compute_cloudinary_thumbs(self):
        for rec in self:
            rec.cover_thumb_url = transform_url(rec.cover_url, 'c_limit,w_900,h_900,f_auto,q_auto') if rec.cover_url else False
            rec.group_photo_thumb_url = transform_url(rec.group_photo_url, 'c_limit,w_900,h_900,f_auto,q_auto') if rec.group_photo_url else False

    @api.depends('cover_url', 'cover_thumb_url', 'group_photo_url', 'group_photo_thumb_url')
    def _compute_event_previews(self):
        for rec in self:
            rec.cover_preview = Markup(
                '<a href="%s" target="_blank" rel="noopener">'
                '<img src="%s" style="max-width:220px;max-height:150px;border-radius:6px;object-fit:cover;border:1px solid #ddd"/>'
                '</a>'
            ) % (rec.cover_url, rec.cover_thumb_url or rec.cover_url) if rec.cover_url else False
            rec.group_photo_preview = Markup(
                '<a href="%s" target="_blank" rel="noopener">'
                '<img src="%s" style="max-width:100%%;max-height:420px;border-radius:6px;object-fit:contain;border:1px solid #ddd"/>'
                '</a>'
            ) % (rec.group_photo_url, rec.group_photo_thumb_url or rec.group_photo_url) if rec.group_photo_url else False

    @api.depends('media_ids.media_type')
    def _compute_counts(self):
        for rec in self:
            types = rec.media_ids.mapped('media_type')
            rec.photo_count = types.count('photo')
            rec.video_count = types.count('video')

    @api.constrains('date_start', 'date_end', 'time_start', 'time_end')
    def _check_dates(self):
        for rec in self:
            if rec.date_end and rec.date_start and rec.date_end < rec.date_start:
                raise ValidationError('The end date must be on or after the start date.')
            for t in (rec.time_start, rec.time_end):
                if t and not 0 <= t < 24:
                    raise ValidationError('Times must be between 00:00 and 23:59.')
            if rec.time_start and rec.time_end and (not rec.date_end or rec.date_end == rec.date_start) and rec.time_end <= rec.time_start:
                raise ValidationError('The end time must be after the start time.')

    def _unique_slug(self, base, taken):
        """base (already slugified) → base, base-2, base-3… not used yet (including archived visits and visits created in the same batch)"""
        slug, n = base, 2
        Event = self.with_context(active_test=False)
        while slug in taken or Event.search_count([('slug', '=', slug), ('id', 'not in', self.ids)]):
            slug, n = '%s-%d' % (base, n), n + 1
        return slug

    def _upload_event_binaries(self, vals, old_cover_pid=None, old_group_pid=None):
        if self.env.context.get('skip_cloudinary_intercept'):
            return vals
        vals = dict(vals)
        slug = vals.get('slug') or (self.slug if len(self) == 1 else 'event')
        if vals.get('cover_image') and not vals.get('cover_url'):
            if old_cover_pid:
                destroy_asset(self.env, old_cover_pid, 'image')
            info = upload_bytes(self.env, vals['cover_image'], filename=f'cover-{slug}.jpg', resource_type='image', subfolder='covers', max_dim=2400)
            vals.update({
                'cover_url': info['url'],
                'cover_public_id': info['public_id'],
                'cover_width': info['width'],
                'cover_height': info['height'],
                'cover_image': False,
            })
        if vals.get('group_photo') and not vals.get('group_photo_url'):
            if old_group_pid:
                destroy_asset(self.env, old_group_pid, 'image')
            info = upload_bytes(self.env, vals['group_photo'], filename=f'group-{slug}.jpg', resource_type='image', subfolder='groups', max_dim=2000)
            vals.update({
                'group_photo_url': info['url'],
                'group_photo_public_id': info['public_id'],
                'group_photo_width': info['width'],
                'group_photo_height': info['height'],
                'group_photo': False,
            })
        return vals

    @api.model_create_multi
    def create(self, vals_list):
        taken = set()
        new_vals_list = []
        for vals in vals_list:
            vals = dict(vals)
            base = slugify_vi(vals.get('slug'))
            if not base:
                year = str(vals.get('date_start') or '')[:4]
                base = slugify_vi(vals.get('name')) or 'su-kien'
                if year and not base.endswith(year):
                    base = '%s-%s' % (base, year)
            vals['slug'] = self._unique_slug(base, taken)
            taken.add(vals['slug'])
            if not self.env.context.get('skip_cloudinary_intercept'):
                vals = self._upload_event_binaries(vals)
            new_vals_list.append(vals)
        return super().create(new_vals_list)

    def write(self, vals):
        if 'slug' in vals:
            vals = dict(vals)
            vals['slug'] = slugify_vi(vals['slug'])
            if not vals['slug']:
                raise ValidationError('The web slug cannot be empty.')
        if not self.env.context.get('skip_cloudinary_intercept') and (vals.get('cover_image') or vals.get('group_photo')):
            for rec in self:
                rec_vals = rec._upload_event_binaries(
                    vals,
                    old_cover_pid=rec.cover_public_id,
                    old_group_pid=rec.group_photo_public_id,
                )
                super(SgtAlbumEvent, rec).write(rec_vals)
            return True
        return super().write(vals)

    def unlink(self):
        pids = []
        for rec in self:
            if rec.cover_public_id:
                pids.append(rec.cover_public_id)
            if rec.group_photo_public_id:
                pids.append(rec.group_photo_public_id)
            for it in rec.item_ids:
                if it.poster_public_id:
                    pids.append(it.poster_public_id)
            for m in rec.media_ids:
                if m.cloudinary_public_id:
                    destroy_asset(self.env, m.cloudinary_public_id, 'video' if m.media_type == 'video' else 'image')
        res = super().unlink()
        for pid in pids:
            destroy_asset(self.env, pid, 'image')
        return res

    def _action_media(self, media_type):
        self.ensure_one()
        action = self.env['ir.actions.act_window']._for_xml_id('sgt_album_web.action_sgt_album_media')
        action['domain'] = [('event_id', '=', self.id)]
        action['context'] = {'default_event_id': self.id, 'default_media_type': media_type, 'search_default_' + media_type: 1}
        return action

    def action_open_album(self):
        """Photos & Videos menu: clicking a visit opens its album (photos and videos, newest first, Upload button)"""
        self.ensure_one()
        action = self.env['ir.actions.act_window']._for_xml_id('sgt_album_web.action_sgt_album_media')
        action['name'] = self.name
        action['domain'] = [('event_id', '=', self.id)]
        action['context'] = {'default_event_id': self.id}
        return action

    def action_view_photos(self):
        return self._action_media('photo')

    def action_view_videos(self):
        return self._action_media('video')


class SgtAlbumEventItem(models.Model):
    """One event within a visit (e.g. two exhibitions held that day): name, halls, organizer, description, own poster"""
    _name = 'sgt.album.event.item'
    _description = 'Event in Visit'
    _order = 'sequence, id'

    event_id = fields.Many2one('sgt.album.event', string='Visit', required=True, ondelete='cascade', index=True)
    sequence = fields.Integer('Sequence', default=10)
    name = fields.Char('Event Name', required=True)
    hall_ids = fields.Many2many('sgt.album.hall', 'sgt_album_event_item_hall_rel', 'item_id', 'hall_id', string='Halls')
    organizer = fields.Char('Organizer')
    description = fields.Text('Description')

    # Cloudinary poster fields
    poster_url = fields.Char('Poster Cloudinary URL', copy=False)
    poster_thumb_url = fields.Char('Poster Thumbnail URL', compute='_compute_poster_thumb', store=True)
    poster_public_id = fields.Char('Poster Public ID', copy=False)
    poster_width = fields.Integer('Poster Width')
    poster_height = fields.Integer('Poster Height')
    poster_preview = fields.Html('Poster Preview', compute='_compute_poster_thumb', sanitize=False)

    # Input / legacy binary field
    poster = fields.Image('Upload Poster', max_width=2400, max_height=2400)
    poster_900 = fields.Image('Poster (Small)', related='poster', max_width=900, max_height=900, store=True)

    @api.depends('poster_url')
    def _compute_poster_thumb(self):
        for rec in self:
            rec.poster_thumb_url = transform_url(rec.poster_url, 'c_limit,w_900,h_900,f_auto,q_auto') if rec.poster_url else False
            rec.poster_preview = Markup(
                '<a href="%s" target="_blank" rel="noopener">'
                '<img src="%s" style="max-width:200px;max-height:130px;border-radius:6px;object-fit:cover;border:1px solid #ddd"/>'
                '</a>'
            ) % (rec.poster_url, rec.poster_thumb_url or rec.poster_url) if rec.poster_url else False

    @api.model
    def _ensure_personal_gallery_store(self):
        Event = self.env['sgt.album.event'].sudo().with_context(active_test=False)
        store = Event.search([('slug', '=', 'sgt-personal-gallery-store')], limit=1)
        if not store:
            store = Event.create({
                'name': '🔒 Kho Lưu Trữ Ảnh Model Cá Nhân (Personal Galleries)',
                'slug': 'sgt-personal-gallery-store',
                'organizer': 'Saigon Trade Personal Gallery',
                'description': 'Kho lưu trữ riêng các ảnh Model của từng thành viên trên trang /gallery.',
                'date_start': fields.Date.context_today(self),
                'active': False,
            })
        return store

    @api.model
    def default_get(self, fields_list):
        res = super().default_get(fields_list)
        if self.env.context.get('personal_gallery_mode'):
            store = self._ensure_personal_gallery_store()
            if 'event_id' in fields_list:
                res['event_id'] = store.id
            if 'name' in fields_list and not res.get('name'):
                res['name'] = f'✨ [Model] {self.env.user.name}'
            if 'organizer' in fields_list:
                res['organizer'] = f'u_{self.env.uid}:model'
        return res

    def _upload_poster_binary(self, vals, old_pid=None):
        if self.env.context.get('skip_cloudinary_intercept'):
            return vals
        vals = dict(vals)
        if vals.get('poster') and not vals.get('poster_url'):
            if old_pid:
                destroy_asset(self.env, old_pid, 'image')
            org = str(vals.get('organizer') or '')
            is_personal = self.env.context.get('personal_gallery_mode') or org.startswith('u_')
            sub = f'personal/u_{self.env.uid}/models' if is_personal else 'posters'
            info = upload_bytes(self.env, vals['poster'], filename='model.jpg' if is_personal else 'poster.jpg', resource_type='image', subfolder=sub, max_dim=2560 if is_personal else 2400)
            vals.update({
                'poster_url': info['url'],
                'poster_public_id': info['public_id'],
                'poster_width': info['width'],
                'poster_height': info['height'],
                'poster': False,
            })
        return vals

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.context.get('skip_cloudinary_intercept'):
            vals_list = [self._upload_poster_binary(vals) for vals in vals_list]
        return super().create(vals_list)

    def write(self, vals):
        if not self.env.context.get('skip_cloudinary_intercept') and vals.get('poster'):
            for rec in self:
                rec_vals = rec._upload_poster_binary(vals, old_pid=rec.poster_public_id)
                super(SgtAlbumEventItem, rec).write(rec_vals)
            return True
        return super().write(vals)

    def unlink(self):
        pids = [rec.poster_public_id for rec in self if rec.poster_public_id]
        res = super().unlink()
        for pid in pids:
            destroy_asset(self.env, pid, 'image')
        return res
