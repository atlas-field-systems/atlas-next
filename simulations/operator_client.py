import asyncio
import json
import ssl
from collections.abc import Callable
from dataclasses import dataclass
from urllib.request import Request, urlopen

from scenario import VERSION


class FailedExpectation(Exception):
    pass


@dataclass
class Operator:
    url: str
    tls: ssl.SSLContext
    key: str = ""
    session: str = ""

    async def request(
        self, path: str, body: dict | None = None, method: str | None = None
    ):
        headers = {"Atlas-Protocol-Version": VERSION}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        if self.session:
            headers["X-Atlas-Session"] = self.session
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = Request(
            self.url.rstrip("/") + path, data=data, headers=headers, method=method
        )

        def read():
            with urlopen(request, context=self.tls, timeout=5) as response:
                raw = response.read()
                return json.loads(raw) if raw else None

        return await asyncio.to_thread(read)

    async def picture(self):
        picture = await self.request("/picture")
        if not isinstance(picture, dict):
            raise TypeError("Invalid Core picture")
        return picture

    async def send_task(self, asset_id: str, command: dict):
        return await self.request("/tasks", {"assetId": asset_id, "command": command})

    async def expect(self, name: str, predicate: Callable[[dict], bool]):
        if not predicate(await self.picture()):
            raise FailedExpectation(name)
