# -*- coding: utf-8 -*-
{
    'name': 'SGT Album Web',
    'version': '19.0.2.5.0',
    'summary': 'Backend for the Saigon Trade event photo album: event visits, photos / videos (Cloudinary), AR filters, halls, access rights',
    'description': """
Backend of the Saigon Trade event photo album (SECC). The web album reads and writes its data through the Odoo API.
All photos and videos are stored on Cloudinary (configured under Photo Album > Configuration > Cloudinary).

Data ("Photo Album" app):
- Event Visits (sgt.album.event): name, web slug, dates, start / end time, halls, organizer, description,
  cover image (poster), group photo; a visit may cover several events.
- Events in Visit (sgt.album.event.item): name, halls, organizer, description, own poster.
- Photos / Videos (sgt.album.media): photo or video stored on Cloudinary, person, department, caption,
  Uploaded By (the Odoo user who posted it, also for photos / videos shared from the web album's photo booth).
- SECC Halls (sgt.album.hall).
- Cloudinary Configuration (sgt.album.config): Cloud Name, API Key, API Secret, Folder.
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
        'views/sgt_album_config_views.xml',
        'views/sgt_album_hall_views.xml',
        'views/sgt_album_media_views.xml',
        'views/sgt_album_event_views.xml',
        'views/sgt_album_filter_views.xml',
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
