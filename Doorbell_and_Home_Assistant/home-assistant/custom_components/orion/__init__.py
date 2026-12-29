"""Orion TV: shows Orion's TVs in Home Assistant and puts cameras and messages on them."""
import asyncio
from datetime import timedelta
import logging
import time

import voluptuous as vol

from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntryState
from homeassistant.const import Platform
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import ConfigEntryNotReady, HomeAssistantError
from homeassistant.helpers import config_validation as cv, entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import OrionClient, OrionError

DOMAIN = "orion"
PLATFORMS = [Platform.MEDIA_PLAYER]
_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = vol.Schema(
    {vol.Optional(DOMAIN): vol.Schema({vol.Required("host"): cv.string, vol.Required("key"): cv.string})},
    extra=vol.ALLOW_EXTRA,
)

SHOW_SCHEMA = vol.Schema(
    {
        vol.Optional("camera"): vol.Any(None, "", cv.entity_id),
        vol.Optional("tvs"): vol.Any(None, cv.entity_ids),
        vol.Optional("pause_tvs"): vol.Any(None, cv.entity_ids),
        vol.Optional("kind", default="notice"): vol.In(["notice", "person", "package", "ring"]),
        vol.Optional("message"): cv.string,
        vol.Optional("where"): cv.string,
        vol.Optional("seconds", default=20): vol.All(vol.Coerce(int), vol.Range(min=5, max=120)),
        vol.Optional("phone", default=True): cv.boolean,
    }
)


async def async_setup(hass, config):
    async def show_camera(call):
        entries = [e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED]
        if not entries:
            raise HomeAssistantError("The Orion integration is not connected")
        entry = entries[0]
        client = entry.runtime_data.client
        data = {k: call.data[k] for k in ("kind", "seconds", "phone", "where")if k in call.data}
        if call.data.get("message"):
            data["label"] = call.data["message"]
        registry = er.async_get(hass)
        for field, key in (("tvs", "tvs"), ("pause_tvs", "pause")):
            if not call.data.get(field):
                continue
            addresses = []
            for entity_id in call.data[field]:
                found = registry.async_get(entity_id)
                if not found or found.platform != DOMAIN:
                    # never fall back to other TVs when a named one is wrong
                    raise HomeAssistantError("%s is not an Orion TV" % entity_id)
                addresses.append(found.unique_id.removeprefix("orion_tv_"))
            data[key] = addresses
        result = await client.alert(data)
        if not result.get("showing"):
            raise HomeAssistantError("Orion did not show it: %s" % result.get("why", "no reason given"))
        if camera := call.data.get("camera"):
            entry.async_create_background_task(
                hass, _send_pictures(hass, client, camera, result["id"], call.data["seconds"]), "orion pictures"
            )
        return {"tv_addresses": result["tvs"]}

    hass.services.async_register(DOMAIN, "show_camera", show_camera, SHOW_SCHEMA, SupportsResponse.OPTIONAL)
    if DOMAIN in config:
        hass.async_create_task(
            hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_IMPORT}, data=dict(config[DOMAIN]))
        )
    return True


async def _send_pictures(hass, client, camera, ident, seconds):
    """Pass still pictures from the camera to Orion, about one a second, while the alert is up."""
    from homeassistant.components.camera import async_get_image

    end = time.monotonic() + seconds
    complained = False
    while time.monotonic() < end:
        started = time.monotonic()
        try:
            image = await async_get_image(hass, camera, timeout=6, width=640, height=480)
            await client.frame(ident, image.content)
        except OrionError as error:
            if "over" in str(error):
                return
            _LOGGER.warning("Orion picture not sent: %s", error)
            return
        except Exception as error:  # a camera hiccup should not end the alert
            if not complained:
                _LOGGER.warning("No picture from %s: %s", camera, error)
                complained = True
        await asyncio.sleep(max(0.2, 1.0 - (time.monotonic() - started)))


class OrionCoordinator(DataUpdateCoordinator):
    def __init__(self, hass, entry, client):
        super().__init__(hass, _LOGGER, name=DOMAIN, config_entry=entry, update_interval=timedelta(seconds=5))
        self.client = client

    async def _async_update_data(self):
        try:
            reply = await self.client.tvs()
        except OrionError as error:
            raise UpdateFailed(str(error)) from error
        return {tv["ip"]: tv for tv in reply["tvs"]}


async def async_setup_entry(hass, entry):
    client = OrionClient(async_get_clientsession(hass), entry.data["host"], entry.data["key"])
    coordinator = OrionCoordinator(hass, entry, client)
    try:
        await coordinator.async_config_entry_first_refresh()
    except ConfigEntryNotReady:
        raise
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
