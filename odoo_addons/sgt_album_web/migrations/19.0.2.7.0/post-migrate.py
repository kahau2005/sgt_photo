# -*- coding: utf-8 -*-
from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    env = api.Environment(cr, SUPERUSER_ID, {})
    Event = env["sgt.album.event"].with_context(active_test=False)

    # Keep personal model gallery hidden from Event Visits (accessible via its dedicated menu)
    personal_store = Event.search([("slug", "=", "sgt-personal-gallery-store"), ("active", "=", True)])
    if personal_store:
        personal_store.write({"active": False})

    # Remove deprecated AI config store & parameters if previously created
    ai_store = Event.search([("slug", "=", "sgt-ai-config-store")])
    if ai_store:
        ai_store.unlink()

    env["ir.config_parameter"].search([
        ("key", "in", ("sgt_album_web.gemini_api_key", "sgt_album_web.gemini_model", "sgt_album_web.ai_model_prompt")),
    ]).unlink()
