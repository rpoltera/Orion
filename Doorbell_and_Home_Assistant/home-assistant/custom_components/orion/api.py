"""Talks to the Orion doorbell service."""
import asyncio

import aiohttp

from homeassistant.exceptions import HomeAssistantError


class OrionError(HomeAssistantError):
    """Orion could not do what was asked."""


class OrionAuthError(OrionError):
    """The key was refused."""


class OrionClient:
    def __init__(self, session, host, key):
        host = host.strip().rstrip("/")
        if "://" not in host:
            host = "http://" + host
        self.base = host
        self._session = session
        self._key = key.strip()

    async def _call(self, method, path, **kwargs):
        headers = {"X-Orion-Key": self._key, **kwargs.pop("headers", {})}
        try:
            async with self._session.request(
                method, self.base + "/doorbell/ha/" + path, headers=headers,
                timeout=aiohttp.ClientTimeout(total=20), **kwargs
            ) as reply:
                if reply.status == 403:
                    raise OrionAuthError("Orion refused the key")
                body = await reply.json(content_type=None)
                if reply.status >= 400:
                    raise OrionError("Orion: %s" % (body or {}).get("error", reply.status))
                return body
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
            raise OrionError("Orion could not be reached (%s)" % type(error).__name__) from error

    async def tvs(self):
        return await self._call("GET", "tvs")

    async def alert(self, data):
        return await self._call("POST", "alert", json=data)

    async def frame(self, ident, data):
        return await self._call(
            "POST", "frame", params={"id": ident}, data=data, headers={"Content-Type": "image/jpeg"}
        )
