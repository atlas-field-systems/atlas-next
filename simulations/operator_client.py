import asyncio
import json
import ssl
from collections.abc import Callable
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass, field
from http.client import IncompleteRead
from urllib.error import URLError
from urllib.request import Request, urlopen

from websockets.asyncio.client import connect
from websockets.client import process_exception
from websockets.exceptions import ConnectionClosed

from scenario import VERSION


class FailedExpectation(Exception):
    pass


def record_id(collection, record):
    if collection == "tasks":
        return record["task"]["taskId"]
    keys = {
        "assets": "assetId",
        "taskQueues": "assetId",
        "gateways": "gatewayId",
        "geoFeatures": "featureId",
        "observations": "observationId",
        "objects": "objectId",
    }
    return record[keys[collection]]


def apply_change(picture, frame):
    current = picture.copy()
    for collection in frame["changed"].keys() | frame["removed"].keys():
        records = {record_id(collection, row): row for row in picture[collection]}
        for key in frame["removed"].get(collection, []):
            records.pop(key, None)
        for row in frame["changed"].get(collection, []):
            records[record_id(collection, row)] = row
        current[collection] = list(records.values())
    return current


def picture_selector(path):
    match path.split("/"):
        case ["", "picture"]:
            return lambda picture: picture
        case ["", "tasks", task_id]:
            return lambda picture: next(
                (row for row in picture["tasks"] if row["task"]["taskId"] == task_id),
                None,
            )
        case ["", "assets", asset_id, "queue"]:

            def queue(picture):
                for row in picture["taskQueues"]:
                    if row["assetId"] == asset_id:
                        return {
                            key: value for key, value in row.items() if key != "assetId"
                        }

            return queue
        case ["", "assets", asset_id, "tasks"]:

            def tasks(picture):
                if any(row["assetId"] == asset_id for row in picture["assets"]):
                    return [
                        row
                        for row in picture["tasks"]
                        if row["task"]["assetId"] == asset_id
                    ]

            return tasks
    return None


@dataclass
class Operator:
    url: str
    tls: ssl.SSLContext
    key: str = ""
    session: str = ""

    on_picture: Callable[[dict], None] | None = None
    on_expect: Callable[[str, bool], None] | None = None

    _reader: asyncio.Task | None = field(default=None, init=False)
    _watchers: asyncio.Lock = field(default_factory=asyncio.Lock, init=False)
    _mode: asyncio.Lock = field(default_factory=asyncio.Lock, init=False)
    _connection: asyncio.Task | None = field(default=None, init=False)
    _users: int = field(default=0, init=False)
    _latest: dict | None = field(default=None, init=False)
    _listeners: set[asyncio.Queue] = field(default_factory=set, init=False)

    def _headers(self):
        headers = {"Atlas-Protocol-Version": VERSION}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        if self.session:
            headers["X-Atlas-Session"] = self.session
        return headers

    async def request(
        self, path: str, body: dict | None = None, method: str | None = None
    ):
        headers = self._headers()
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

    def _connect(self, query):
        uri = self.url.rstrip("/").replace("http", "ws", 1) + "/events" + query
        return connect(
            uri,
            ssl=self.tls if uri.startswith("wss:") else None,
            additional_headers=self._headers(),
            max_size=None,
        )

    @asynccontextmanager
    async def events(self, *, after: str | None = None):
        async with self._mode:
            if self._connection is not None:
                self._connection.cancel()
                await asyncio.gather(self._connection, return_exceptions=True)
            async with self._connect(f"?after={after}" if after else "") as socket:
                yield socket

    async def picture(self):
        picture = await self.request("/picture")
        if not isinstance(picture, dict):
            raise TypeError("Invalid Core picture")
        return picture

    async def _receive_pictures(self):
        try:
            async with self._connect("?stream=picture") as socket:
                async for message in socket:
                    frame = json.loads(message)
                    if not isinstance(frame, dict):
                        raise TypeError("Invalid Picture stream frame")
                    match frame.pop("type", None):
                        case "picture":
                            picture = frame
                        case "pictureChange" if self._latest is not None:
                            picture = apply_change(self._latest, frame)
                        case _:
                            raise TypeError("Unexpected Picture stream frame")
                    self._latest = picture
                    if self.on_picture:
                        self.on_picture(picture)
                    for listener in self._listeners:
                        listener.put_nowait(picture)
        finally:
            self._latest = None

    async def _read_pictures(self):
        while True:
            # Explicit event-log reads hold the connection until their context exits.
            async with self._mode:
                self._connection = asyncio.create_task(self._receive_pictures())
            try:
                (result,) = await asyncio.gather(
                    self._connection, return_exceptions=True
                )
                if (
                    isinstance(result, Exception)
                    and not isinstance(result, ConnectionClosed)
                    and process_exception(result) is not None
                ):
                    raise result
            finally:
                self._connection = None
            await asyncio.sleep(0.1)

    @asynccontextmanager
    async def watch_picture(self):
        async with self._watchers:
            if self._reader is None:
                self._reader = asyncio.create_task(self._read_pictures())
            reader = self._reader
            self._users += 1
        try:
            yield reader
        finally:
            async with self._watchers:
                self._users -= 1
                if not self._users:
                    reader.cancel()
                    await asyncio.gather(reader, return_exceptions=True)
                    self._reader = None

    async def send_task(self, asset_id: str, command: dict):
        return await self.request("/tasks", {"assetId": asset_id, "command": command})

    @asynccontextmanager
    async def picture_updates(self):
        """Buffer ordered pictures when an action may finish before its expectation starts."""
        async with self.watch_picture() as reader:
            queue = asyncio.Queue()
            self._listeners.add(queue)
            if self._latest is not None:
                queue.put_nowait(self._latest)

            async def next_picture():
                update = asyncio.create_task(queue.get())
                try:
                    await asyncio.wait(
                        (update, reader), return_when=asyncio.FIRST_COMPLETED
                    )
                    if reader.done():
                        reader.result()
                    return update.result()
                finally:
                    update.cancel()

            try:
                yield next_picture
            finally:
                self._listeners.remove(queue)

    async def _read_endpoint(self, path, retry):
        while True:
            try:
                return await self.request(path)
            except ConnectionError, TimeoutError, IncompleteRead:
                if not retry:
                    raise
            except URLError as error:
                if not retry or not isinstance(
                    error.reason, (ConnectionError, TimeoutError)
                ):
                    raise
            await asyncio.sleep(0.1)

    async def expect(
        self, name, predicate, *, path="/picture", timeout=None, updates=None
    ):
        select = picture_selector(path)
        deadline = asyncio.timeout(timeout if timeout is not None else 5)
        try:
            async with deadline, AsyncExitStack() as stack:
                if select and updates is None:
                    updates = await stack.enter_async_context(self.picture_updates())
                while True:
                    value = select(await updates()) if select and updates else None
                    if value is None:
                        # Missing picture resources keep the endpoint's own HTTP error.
                        value = await self._read_endpoint(path, timeout is not None)
                    passed = predicate(value)
                    if passed or (select is None and timeout is None):
                        break
                    if select is None:
                        # Endpoints outside the picture can change without a stream update.
                        await asyncio.sleep(0.03)
        except TimeoutError:
            if not deadline.expired():
                raise
            self.check(name, False)
            raise
        self.check(name, passed)
        return value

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
