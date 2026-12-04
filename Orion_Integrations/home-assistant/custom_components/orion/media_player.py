"""One media player for each TV Orion knows. It reports; it cannot control the TV yet."""
from homeassistant.components.media_player import MediaPlayerEntity, MediaPlayerState
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

STATES = {"playing": MediaPlayerState.PLAYING, "on": MediaPlayerState.ON, "off": MediaPlayerState.OFF}


async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = entry.runtime_data
    known = set()

    @callback
    def add_new():
        new = set(coordinator.data or {}) - known
        known.update(new)
        if new:
            async_add_entities(OrionTv(coordinator, ip) for ip in sorted(new))

    add_new()
    entry.async_on_unload(coordinator.async_add_listener(add_new))


class OrionTv(CoordinatorEntity, MediaPlayerEntity):
    _attr_has_entity_name = True
    _attr_name = None

    def __init__(self, coordinator, ip):
        super().__init__(coordinator)
        self.ip = ip
        tv = coordinator.data[ip]
        self._attr_unique_id = "orion_tv_" + ip
        self._attr_device_info = DeviceInfo(
            identifiers={("orion", ip)}, name="Orion " + tv["name"], model=tv["type"], manufacturer="Orion"
        )

    @property
    def _tv(self):
        return (self.coordinator.data or {}).get(self.ip)

    @property
    def available(self):
        return super().available and self._tv is not None

    @property
    def state(self):
        return STATES.get(self._tv["state"]) if self._tv else None

    @property
    def media_title(self):
        return (self._tv or {}).get("title") or None

    @property
    def app_name(self):
        return (self._tv or {}).get("app") or None

    @property
    def extra_state_attributes(self):
        tv = self._tv or {}
        return {
            "ip_address": self.ip,
            "tv_type": tv.get("type"),
            "can_show_picture": tv.get("can_show"),
            "ticked_in_orion": tv.get("ticked"),
            "note": tv.get("note") or None,
        }
