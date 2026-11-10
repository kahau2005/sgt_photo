# -*- coding: utf-8 -*-
import json
import logging

from odoo import api, fields, models

from .sgt_album_cloudinary import destroy_asset, upload_bytes

_logger = logging.getLogger(__name__)


class SgtAlbumFilter(models.Model):
    """Custom AR Filter / Effect created in Filter Studio and used in Photo Booth."""
    _name = 'sgt.album.filter'
    _description = 'AR Filter / Effect'
    _order = 'sequence, id desc'

    name = fields.Char('Filter Name', required=True, index=True)
    code = fields.Char('Filter Code', required=True, index=True, copy=False,
                       help='Unique identifier used by the web Photo Booth and Filter Studio.')
    icon = fields.Char('Icon / Emoji', default='✨')
    sequence = fields.Integer('Sequence', default=10)
    active = fields.Boolean('Active', default=True)
    author_name = fields.Char('Author')
    uploaded_by = fields.Many2one('res.users', string='Created By', default=lambda self: self.env.user, ondelete='set null')
    config_json = fields.Text('Filter Configuration (JSON)', required=True, default='{}',
                              help='Full JSON configuration including beauty, makeup, color grading, and Cloudinary sticker URLs.')
    sticker_count = fields.Integer('Stickers', compute='_compute_sticker_count', store=True)

    _code_uniq = models.Constraint('UNIQUE(code)', 'This filter code already exists.')

    @api.depends('config_json')
    def _compute_sticker_count(self):
        for rec in self:
            try:
                data = json.loads(rec.config_json or '{}')
                stks = data.get('stickers') or []
                rec.sticker_count = len(stks) if isinstance(stks, list) else 0
            except Exception:
                rec.sticker_count = 0

    def _upload_base64_stickers(self, config_str):
        """Ensure any base64 data:image/... sticker inside config_json is uploaded to Cloudinary."""
        try:
            data = json.loads(config_str or '{}')
        except Exception:
            return config_str
        stks = data.get('stickers')
        if not isinstance(stks, list):
            return config_str
        changed = False
        for stk in stks:
            if not isinstance(stk, dict):
                continue
            url = stk.get('url') or ''
            if url.startswith('data:image/'):
                try:
                    header, b64 = url.split(',', 1)
                    ext = 'png' if 'png' in header else 'webp' if 'webp' in header else 'png'
                    fname = f"{stk.get('id') or 'sticker'}.{ext}"
                    info = upload_bytes(self.env, b64, filename=fname, resource_type='image', subfolder='stickers', max_dim=512)
                    stk['url'] = info['url']
                    stk['public_id'] = info['public_id']
                    changed = True
                except Exception as e:
                    _logger.warning('Failed to upload sticker PNG to Cloudinary: %s', e)
        return json.dumps(data, ensure_ascii=False) if changed else config_str

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.context.get('skip_cloudinary_intercept'):
            for vals in vals_list:
                if vals.get('config_json'):
                    vals['config_json'] = self._upload_base64_stickers(vals['config_json'])
        return super().create(vals_list)

    def write(self, vals):
        if not self.env.context.get('skip_cloudinary_intercept') and vals.get('config_json'):
            vals = dict(vals, config_json=self._upload_base64_stickers(vals['config_json']))
        return super().write(vals)

    def unlink(self):
        public_ids = []
        for rec in self:
            try:
                data = json.loads(rec.config_json or '{}')
                for stk in (data.get('stickers') or []):
                    if isinstance(stk, dict) and stk.get('public_id'):
                        public_ids.append(stk['public_id'])
            except Exception:
                pass
        res = super().unlink()
        for pid in set(public_ids):
            destroy_asset(self.env, pid, 'image')
        return res

