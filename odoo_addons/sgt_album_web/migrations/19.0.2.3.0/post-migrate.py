# -*- coding: utf-8 -*-
"""19.0.2.3.0 adds Uploaded By. When a stored field is added, Odoo fills existing rows with its default (here the user
running the upgrade, usually OdooBot), so right after the upgrade every existing photo / video gets the user who created it."""


def migrate(cr, version):
    cr.execute("UPDATE sgt_album_media SET uploaded_by = create_uid WHERE create_uid IS NOT NULL")
