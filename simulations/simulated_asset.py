import asyncio
import json
import math
from contextlib import asynccontextmanager
from dataclasses import dataclass

from websockets.asyncio.client import ClientConnection, connect

from scenario import VERSION


@dataclass
class Movement:
    start: tuple[float, float, float]
    end: tuple[float, float, float]
    duration: float
    elapsed: float = 0


class SimulatedAsset:
    def __init__(self, socket: ClientConnection, refuse: dict[str, str]):
        self.socket = socket
        self.refuse = refuse
        self.position = (0.0, 0.0, 0.0)
        self.heading = 0.0
        self.paused = False
        self.confirmed_pause: bool | None = None
        self.queue: list[str] = []
        self.commands: dict[str, dict] = {}
        self.finished: set[str] = set()
        self.active: str | None = None
        self.movement: Movement | None = None

    async def send(self, kind, record):
        await self.socket.send(json.dumps({"kind": kind, "record": record}))

    async def finish(self, task_id, state, **details):
        self.finished.add(task_id)
        if self.active == task_id:
            self.active = self.movement = None
        await self.send("taskState", {"taskId": task_id, "state": state, **details})

    def trajectory(self, command):
        lat, lon, alt = self.position
        name = command["name"]
        if name in ("takeoff", "land"):
            return Movement(
                self.position, (lat, lon, 10.0 if name == "takeoff" else 0.0), 0.5
            )
        if name == "return-home":
            end = (0.0, 0.0, alt)
        else:
            end = (
                command["latitude"],
                command["longitude"],
                command.get("altitude", alt),
            )
        north = (end[0] - lat) * 111_320
        east = (end[1] - lon) * 111_320 * math.cos(math.radians(lat))
        if north or east:
            self.heading = math.degrees(math.atan2(east, north)) % 360
        distance = math.hypot(north, east, end[2] - alt)
        return Movement(self.position, end, max(0.05, distance / 20))

    async def report_position(self):
        latitude, longitude, altitude = self.position
        await self.send(
            "report",
            {
                "kind": "position",
                "payload": {
                    "latitude": latitude,
                    "longitude": longitude,
                    "altitude": altitude,
                    "heading": self.heading,
                },
            },
        )

    async def apply(self, state):
        for setting in state["settings"]:
            if setting["name"] == "pause" and setting["value"] != self.confirmed_pause:
                self.paused = self.confirmed_pause = setting["value"]
                if self.paused:
                    await self.report_position()
                await self.send("report", {"kind": "setting", "payload": setting})
        self.commands = {}
        for item in state["tasks"]:
            task = item["task"]
            task_id = task["taskId"]
            if task_id in self.finished or task["state"] in (
                "done",
                "failed",
                "cancelled",
            ):
                continue
            if item["requests"].get("cancelRequested"):
                await self.finish(task_id, "cancelled")
            else:
                self.commands[task_id] = task["command"]
        order = [
            i for i in state["wantedOrder"] if i in self.commands and i != self.active
        ]
        if order != self.queue:
            self.queue = order
            await self.send("queue", {"queue": order})

    async def run(self):
        loop = asyncio.get_running_loop()
        await self.report_position()
        last = loop.time()
        last_report = last
        while True:
            if self.active is None and self.queue and not self.paused:
                task_id = self.queue.pop(0)
                await self.send("queue", {"queue": self.queue})
                command = self.commands[task_id]
                if command["name"] in self.refuse:
                    await self.finish(
                        task_id, "failed", reason=self.refuse[command["name"]]
                    )
                    continue
                self.active = task_id
                self.movement = self.trajectory(command)
                await self.send("taskState", {"taskId": task_id, "state": "running"})
                last = loop.time()

            moving = self.movement is not None and not self.paused
            try:
                async with asyncio.timeout(0.05 if moving else None):
                    frame = json.loads(await self.socket.recv())
            except TimeoutError:
                frame = None
            now = loop.time()
            if moving and self.movement and self.active:
                movement = self.movement
                movement.elapsed += now - last
                fraction = min(1.0, movement.elapsed / movement.duration)
                self.position = tuple(
                    a + (b - a) * fraction for a, b in zip(movement.start, movement.end)
                )
                if fraction == 1.0:
                    self.position = movement.end
                if now - last_report >= 0.1 or fraction == 1.0:
                    await self.report_position()
                    last_report = now
                if fraction == 1.0:
                    await self.finish(self.active, "done")
            last = now
            if frame is not None:
                if frame["kind"] != "state":
                    raise ValueError(f"Unexpected gateway frame {frame!r}")
                await self.apply(frame["record"])


@asynccontextmanager
async def simulated_asset(
    link: str,
    refuse: dict[str, str] | None = None,
    *,
    secret: str = "",
    link_identity: str = "quad-1",
):
    async with connect(link) as socket:
        asset = SimulatedAsset(socket, refuse or {})
        await asset.send(
            "hello",
            {
                "linkIdentity": link_identity,
                "protocolVersion": VERSION,
                "secret": secret,
                "description": {
                    "type": "quadcopter",
                    "reports": ["position", "setting"],
                    "commands": ["takeoff", "land", "move-to", "return-home"],
                    "settings": ["pause"],
                },
            },
        )
        welcome = json.loads(await socket.recv())
        if welcome["kind"] != "welcome":
            raise ValueError(f"Gateway refused simulated Asset: {welcome!r}")
        async with asyncio.TaskGroup() as group:
            worker = group.create_task(asset.run())
            try:
                yield asset
            finally:
                worker.cancel()
