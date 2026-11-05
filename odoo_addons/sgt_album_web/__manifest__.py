# -*- coding: utf-8 -*-
{
    'name': 'SGT Album Web',
    'version': '19.0.2.3.3',
    'summary': 'Backend for the Saigon Trade event photo album: event visits, photos / videos, halls, access rights',
    'description': """
Backend of the Saigon Trade event photo album (SECC). The web album reads and writes its data through the Odoo API.

Data ("Photo Album" app):
- Event Visits (sgt.album.event): name, web slug, dates, start / end time, halls, organizer, description,
  cover image (poster), group photo; a visit may cover several events.
- Events in Visit (sgt.album.event.item): name, halls, organizer, description, own poster.
- Photos / Videos (sgt.album.media): a photo (downscaled to at most 2560px, plus an 800px version) or a video file,
  person, department, caption, Uploaded By (the Odoo user who posted it, also for photos / videos shared from the
  web album's photo booth, where users log in with their Odoo account).
- SECC Halls (sgt.album.hall).

Photos & Videos menu: the visits as a list (newest first); clicking a visit opens its album, where
"Upload Photos / Videos" sends many files at once in 8 MiB parts with a progress bar (large phone videos included:
no 128 MiB request limit, videos are moved into the filestore without being loaded into memory).

Access rights (Settings > Users > Access Rights > SGT Album Web Access):
- User (default for every internal user): view, upload photos / videos, edit their own uploads.
- Administrator: User rights plus managing visits / events / halls, editing and deleting any photo / video.
On first install, the web's technical account (albumweb@saigontrade.vn) and the Odoo administrator get Administrator.
""",
    'author': 'Saigon Trade',
    'category': 'SGT Album Web',
    'license': 'LGPL-3',
    'depends': ['base', 'mail'],
    'data': [
        'security/sgt_album_web_groups.xml',
        'security/ir.model.access.csv',
        'security/sgt_album_web_rules.xml',
        'data/sgt_album_hall_data.xml',
        'views/sgt_album_hall_views.xml',
        'views/sgt_album_media_views.xml',
        'views/sgt_album_event_views.xml',
        'views/sgt_album_web_menus.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'sgt_album_web/static/src/media_kanban/*',
        ],
    },
    'installable': True,
    'application': True,
}
