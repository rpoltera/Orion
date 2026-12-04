"""Setting up the Orion integration."""
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import OrionAuthError, OrionClient, OrionError


class OrionFlow(config_entries.ConfigFlow, domain="orion"):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            try:
                await OrionClient(async_get_clientsession(self.hass), user_input["host"], user_input["key"]).tvs()
            except OrionAuthError:
                errors["base"] = "bad_key"
            except OrionError:
                errors["base"] = "cannot_connect"
            else:
                return await self._finish(user_input)
        schema = vol.Schema({vol.Required("host"): str, vol.Required("key"): str})
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_import(self, data):
        return await self._finish(data)

    async def _finish(self, data):
        await self.async_set_unique_id("orion")
        self._abort_if_unique_id_configured(updates=dict(data))
        return self.async_create_entry(title="Orion", data=dict(data))
