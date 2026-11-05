# -*- coding: utf-8 -*-
import re
import unicodedata

from odoo import api, fields, models
from odoo.exceptions import ValidationError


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
    week = fields.Integer('Week', compute='_compute_week', store=True, help='ISO week of the start date.')
    hall_ids = fields.Many2many('sgt.album.hall', 'sgt_album_event_hall_rel', 'event_id', 'hall_id', string='Halls')
    organizer = fields.Char('Organizer')
    description = fields.Text('Description')
    cover_image = fields.Image('Cover Image (Poster)', max_width=2400, max_height=2400)
    cover_image_900 = fields.Image('Cover Image (Small)', related='cover_image', max_width=900, max_height=900, store=True)
    group_photo = fields.Image('Group Photo', max_width=2000, max_height=2000)
    group_photo_900 = fields.Image('Group Photo (Small)', related='group_photo', max_width=900, max_height=900, store=True)
    item_ids = fields.One2many('sgt.album.event.item', 'event_id', string='Events', copy=True)
    media_ids = fields.One2many('sgt.album.media', 'event_id', string='Photos & Videos')
    photo_count = fields.Integer('Photos', compute='_compute_counts', store=True)
    video_count = fields.Integer('Videos', compute='_compute_counts', store=True)
    active = fields.Boolean('Active', default=True, tracking=True)

    _slug_uniq = models.Constraint('UNIQUE(slug)', 'This web slug is already used by another visit.')

    @api.depends('date_start')
    def _compute_week(self):
        for rec in self:
            rec.week = rec.date_start.isocalendar()[1] if rec.date_start else 0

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

    @api.model_create_multi
    def create(self, vals_list):
        taken = set()
        for vals in vals_list:
            base = slugify_vi(vals.get('slug'))
            if not base:
                year = str(vals.get('date_start') or '')[:4]
                base = slugify_vi(vals.get('name')) or 'su-kien'
                if year and not base.endswith(year):
                    base = '%s-%s' % (base, year)
            vals['slug'] = self._unique_slug(base, taken)
            taken.add(vals['slug'])
        return super().create(vals_list)

    def write(self, vals):
        if 'slug' in vals:
            vals['slug'] = slugify_vi(vals['slug'])
            if not vals['slug']:
                raise ValidationError('The web slug cannot be empty.')
        return super().write(vals)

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
    poster = fields.Image('Poster', max_width=2400, max_height=2400)
    poster_900 = fields.Image('Poster (Small)', related='poster', max_width=900, max_height=900, store=True)
