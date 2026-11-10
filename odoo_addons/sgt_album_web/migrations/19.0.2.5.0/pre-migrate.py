import importlib
import logging
from odoo import api, SUPERUSER_ID

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    """Ensure sgt.album.filter is loaded in memory even if Odoo was upgraded via UI without restart."""
    try:
        from odoo.addons.sgt_album_web.models import sgt_album_cloudinary
        importlib.reload(sgt_album_cloudinary)
    except Exception as exc:
        _logger.warning("Could not reload sgt_album_cloudinary in pre-migrate: %s", exc)

    try:
        from odoo.addons.sgt_album_web.models import sgt_album_filter
        importlib.reload(sgt_album_filter)
        env = api.Environment(cr, SUPERUSER_ID, {})
        if 'sgt.album.filter' not in env.registry:
            cls = sgt_album_filter.SgtAlbumFilter
            cls._build_model(env.registry, cr)
            env.registry.setup_models(cr)
            env.registry.init_models(cr, ['sgt.album.filter'], {'module': 'sgt_album_web'})
            _logger.info("Dynamically registered sgt.album.filter in registry during pre-migrate.")
    except Exception as exc:
        _logger.warning("Could not dynamically register sgt.album.filter in pre-migrate: %s", exc)

