# -*- coding: utf-8 -*-
from odoo import fields, models


class SgtAlbumHall(models.Model):
    """Halls at SECC, offered when creating visits and events"""
    _name = 'sgt.album.hall'
    _description = 'SECC Hall'
    _order = 'sequence, name'

    name = fields.Char('Hall Name', required=True)
    sequence = fields.Integer('Sequence', default=10)
    active = fields.Boolean('Active', default=True)

    _name_uniq = models.Constraint('UNIQUE(name)', 'This hall already exists.')
