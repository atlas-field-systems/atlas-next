import asyncio
import json
import ssl
from collections.abc import Callable
from dataclasses import dataclass
from http.client import IncompleteRead
from urllib.error import URLError
from urllib.request import Request, urlopen

from websockets.asyncio.client import connect

from scenario import VERSION


class FailedExpectation(Exception):
    pass


@dataclass
class Operator:
    url: str
    tls: ssl.SSLContext
    key: str = ""
    session: str = ""

    on_picture: Callable[[dict], None] | None = None
    on_expect: Callable[[str, bool], None] | None = None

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
                if response.headers.get_content_type() == "application/octet-stream":
                    return raw
                return json.loads(raw) if raw else None

        return await asyncio.to_thread(read)

    def events(self, *, after: str | None = None):
        headers = {"Atlas-Protocol-Version": VERSION}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        return connect(
            self.url.rstrip("/").replace("https://", "wss://", 1)
            + "/events"
            + (f"?after={after}" if after else ""),
            ssl=self.tls,
            additional_headers=headers,
        )

    async def picture(self):
        return self.observe_picture(await self.request("/picture"))

    def observe_picture(self, picture):
        if not isinstance(picture, dict):
            raise TypeError("Invalid Core picture")
        if self.on_picture:
            self.on_picture(picture)
        return picture

    async def send_task(self, asset_id: str, command: dict):
        return await self.request("/tasks", {"assetId": asset_id, "command": command})

    async def expect(self, name, predicate, *, path="/picture", timeout=None):
        def matches(value):
            if path == "/picture":
                self.observe_picture(value)
            return predicate(value)

        if timeout is None:
            self.check(name, matches(await self.request(path)))
            return
        deadline = asyncio.timeout(timeout)
        try:
            async with deadline:
                while True:
                    try:
                        value = await self.request(path)
                    except ConnectionError, TimeoutError, IncompleteRead:
                        pass
                    except URLError as error:
                        if not isinstance(
                            error.reason, (ConnectionError, TimeoutError)
                        ):
                            raise
                    else:
                        if matches(value):
                            break
                    await asyncio.sleep(0.03)
        except TimeoutError:
            if not deadline.expired():
                raise
            self.check(name, False)
        else:
            self.check(name, True)

    async def next_event(self, name, events, predicate, *, timeout=8):
        try:
            async with asyncio.timeout(timeout):
                while True:
                    event = json.loads(await events.recv())
                    if predicate(event):
                        break
        except TimeoutError:
            self.check(name, False)
            raise
        self.check(name, True)
        return event

    def check(self, name: str, passed: bool):
        if self.on_expect:
            self.on_expect(name, passed)
        if not passed:
            raise FailedExpectation(name)
