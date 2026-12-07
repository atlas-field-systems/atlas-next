import asyncio
import inspect
import json
import math
import os
import sqlite3
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager, closing
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from websockets.asyncio.client import ClientConnection
from websockets.exceptions import ConnectionClosed

from asset_types import TYPES, AssetType
from scenario import VERSION, connect_asset, protocol_validator, welcome_asset_id


@dataclass
class Movement:
    start: tuple[float, float, float]
    end: tuple[float, float, float]
    duration: float
    elapsed: float = 0


type CommandOverride = Callable[
    [SimulatedAsset, dict, Callable[[dict], Movement]],
    Movement | Awaitable[Movement | None],
]


NOTE_TEXT = protocol_validator("urn:atlas:text").evolve(
    schema={"$ref": "urn:atlas:text#/definitions/note"}
)


def _is_reason(reason: str) -> bool:
    # The Gateway's JavaScript validator also treats U+FEFF as whitespace.
    return bool(reason.replace("\ufeff", "").strip()) and NOTE_TEXT.is_valid(reason)


class SimulatedAsset:
    def __init__(
        self,
        link: str,
        greeting: dict,
        refuse: dict[str, str],
        kind: AssetType,
        overrides: dict[str, CommandOverride],
        on_error: Callable[[list[str]], None] | None,
    ):
        for command, reason in refuse.items():
            if not _is_reason(reason):
                raise ValueError(
                    f"Refusal reason for {command!r} must contain non-whitespace text"
                    " and follow the Protocol note rule"
                )
        self.overrides = overrides
        self.on_error = on_error
        self.orbit_origin: tuple[float, float, float] | None = None
        self.orbit_elapsed = 0.0
        self.kind = kind
        self.link = link
        self.greeting = greeting
        self.asset_id: str | None = None
        self.socket: ClientConnection | None = None
        self.last_availability: tuple[str, ...] | None = None
        self.write_lock = asyncio.Lock()
        self.uploads: dict[str, asyncio.Future[str]] = {}
        self.pending_task_states: dict[str, dict] = {}
        self.refuse = refuse
        self.position = (0.0, 0.0, 0.0)
        self.heading = 0.0
        self.started = asyncio.get_running_loop().time()
        self.paused = False
        self.queue: list[str] = []
        self.commands: dict[str, dict] = {}
        self.finished: set[str] = set()
        self.active: str | None = None
        self.movement: Movement | None = None

        self.behavior: asyncio.Task[None] | None = None
        self.arrived = asyncio.Event()

    async def move(self, movement: Movement):
        """Follow a trajectory using the simulator's pause-aware movement loop."""
        self.arrived.clear()
        self.movement = movement
        await self.arrived.wait()

    async def execute(self, command):
        handler = self.overrides.get(command["name"])
        result = (
            handler(self, command, self.trajectory)
            if handler
            else self.trajectory(command)
        )
        if inspect.isawaitable(result):
            result = await result
        if result is not None:
            await self.move(result)

    async def stop_behavior(self):
        if self.behavior:
            self.behavior.cancel()
            await asyncio.gather(self.behavior, return_exceptions=True)
            self.behavior = None
        self.movement = None

    def link_closed(self, socket: ClientConnection):
        if self.socket is socket:
            self.socket = None
            for stored in self.uploads.values():
                if not stored.done():
                    stored.set_exception(
                        ConnectionError("Asset disconnected during upload")
                    )

    async def send(self, kind, record):
        async with self.write_lock:
            socket = self.socket
            if socket is not None:
                try:
                    await socket.send(json.dumps({"kind": kind, "record": record}))
                    return
                except ConnectionClosed:
                    self.link_closed(socket)
            if kind == "taskState":
                self.pending_task_states[record["taskId"]] = record

    async def report(self, kind: str, value: object):
        # Observations travel in their own Fieldlink frame (D122).
        if kind == "observation":
            await self.observe(value)
        else:
            await self.send("report", {"kind": kind, "payload": value})

    def declares_report(self, kind: str) -> bool:
        return kind in self.greeting["description"]["reports"]

    async def upload(self, name: str, data: bytes) -> str:
        ref = str(uuid4())
        stored = asyncio.get_running_loop().create_future()
        try:
            async with self.write_lock:
                socket = self.socket
                if socket is None:
                    raise ConnectionError("Asset is disconnected")
                self.uploads[ref] = stored
                header = {"ref": ref, "name": name, "size": len(data)}
                try:
                    await socket.send(json.dumps({"kind": "object", "record": header}))
                    await socket.send(data)
                except ConnectionClosed:
                    self.link_closed(socket)
            return await asyncio.wait_for(stored, timeout=5)
        finally:
            self.uploads.pop(ref, None)
            stored.cancel()

    def observer_position(self):
        latitude, longitude, altitude = self.position
        return {
            "latitude": latitude,
            "longitude": longitude,
            "horizontalError": {"type": "circle", "radius": 5},
            "altitude": {"value": altitude, "error": 1},
        }

    async def observe(self, record: object):
        await self.send("observation", record)

    def new_observation_thread(self) -> str:
        if self.asset_id is None:
            raise ValueError("Register the Asset before starting an Observation thread")
        state = Path(os.getenv("XDG_STATE_HOME") or Path.home() / ".local/state")
        directory = Path(
            os.getenv("ATLAS_SIM_ASSET_STATE_DIR") or state / "atlas/simulated-assets"
        )
        directory.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(directory / "threads.sqlite")) as db, db:
            db.execute("PRAGMA synchronous = EXTRA")
            db.execute(
                "CREATE TABLE IF NOT EXISTS counters (identity TEXT PRIMARY KEY, last INTEGER NOT NULL)"
            )
            rows = db.execute(
                """INSERT INTO counters VALUES (?, 1)
                   ON CONFLICT(identity) DO UPDATE SET last = last + 1
                   WHERE last < 999999999999999 RETURNING last""",
                (self.greeting["linkIdentity"],),
            ).fetchall()
            if not rows:
                raise ValueError("Observation thread counter exhausted")
        return f"{self.asset_id}.{rows[0][0]}"

    async def disconnect(self):
        socket = self.socket
        if socket is not None:
            self.link_closed(socket)
            await socket.close()

    async def reconnect(self):
        if self.socket is not None:
            return
        socket = await connect_asset(self.link)
        try:
            availability = self.available_commands()
            greeting = {**self.greeting, "availableCommands": availability}
            await socket.send(json.dumps({"kind": "hello", "record": greeting}))
            self.asset_id = welcome_asset_id(json.loads(await socket.recv()))
            self.last_availability = availability
            self.socket = socket
            await self.report_command_availability()
            await self.report_position()
            pending, self.pending_task_states = self.pending_task_states, {}
            for record in pending.values():
                await self.send("taskState", record)
            await self.send("queue", {"queue": self.queue})
        except BaseException:
            self.socket = None
            await socket.close()
            raise

    def destination_altitude(self, command, current):
        match command["name"]:
            case "takeoff":
                return 10.0
            case "land":
                return 0.0
            case "move-to" if self.kind.name != "rover":
                return command.get("altitude", current)
            case _:
                return current

    def available_commands(self) -> tuple[str, ...]:
        if self.kind.grounded == self.kind.airborne:
            return self.kind.grounded
        altitude = self.position[2]
        if self.active and self.behavior and not self.behavior.done():
            command = self.commands.get(self.active)
            if self.movement:
                altitude = self.movement.end[2]
            elif command:
                altitude = self.destination_altitude(command, altitude)
        for task_id in self.queue:
            command = self.commands.get(task_id)
            if (
                command
                and command["name"] not in self.refuse
                and command["name"] in self.kind.available_commands(altitude)
            ):
                altitude = self.destination_altitude(command, altitude)
        return self.kind.available_commands(altitude)

    async def report_command_availability(self):
        if self.socket is None:
            return
        available = self.available_commands()
        if available != self.last_availability:
            self.last_availability = available
            await self.report("commandAvailability", {"availableCommands": available})

    async def finish(self, task_id, state, **details):
        self.finished.add(task_id)
        if self.active == task_id:
            await self.stop_behavior()
            self.active = None
        await self.send("taskState", {"taskId": task_id, "state": state, **details})

    def trajectory(self, command):
        lat, lon, alt = self.position
        name = command["name"]
        destination_altitude = self.destination_altitude(command, alt)
        if name in ("takeoff", "land"):
            return Movement(self.position, (lat, lon, destination_altitude), 0.5)
        if name == "return-home":
            end = (0.0, 0.0, alt)
        else:
            end = (
                command["latitude"],
                command["longitude"],
                destination_altitude,
            )
        north = (end[0] - lat) * 111_320
        east = (end[1] - lon) * 111_320 * math.cos(math.radians(lat))
        if north or east:
            self.heading = math.degrees(math.atan2(east, north)) % 360
        distance = math.hypot(north, east, end[2] - alt)
        return Movement(self.position, end, max(0.05, distance / self.kind.speed))

    def circle(self, seconds):
        if self.orbit_origin is None:
            self.orbit_origin = self.position
            self.orbit_elapsed = 0.0
        self.orbit_elapsed += seconds
        lat, lon, altitude = self.orbit_origin
        # A five-metre holding circle starts at the current position.
        angle = self.orbit_elapsed * self.kind.speed / 5
        north = 5 * math.sin(angle)
        east = 5 * (1 - math.cos(angle))
        latitude = max(-90, min(90, lat + north / 111_320))
        longitude = lon + east / (111_320 * max(1e-6, math.cos(math.radians(lat))))
        self.position = (latitude, (longitude + 180) % 360 - 180, altitude)
        self.heading = math.degrees(angle) % 360

    async def report_camera(
        self, *, bearing: float, elevation: float, fov_x: float, fov_y: float
    ):
        await self.report(
            "camera",
            {
                "bearing": bearing,
                "elevation": elevation,
                "fovX": fov_x,
                "fovY": fov_y,
            },
        )

    async def report_position(self):
        if not self.declares_report("position"):
            return
        latitude, longitude, altitude = self.position
        await self.report(
            "position",
            {
                "latitude": latitude,
                "longitude": longitude,
                "altitude": altitude,
                "heading": self.heading,
            },
        )

    async def apply(self, state):
        pause = next((s for s in state["settings"] if s["name"] == "pause"), None)
        if "pause" in self.greeting["description"]["settings"]:
            if pause is not None and pause["value"] != self.paused:
                self.paused = pause["value"]
                if self.paused:
                    await self.report_position()
            if self.declares_report("setting"):
                await self.report("setting", {"name": "pause", "value": self.paused})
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
        changed = order != self.queue
        self.queue = order
        await self.report_command_availability()
        if changed:
            await self.send("queue", {"queue": order})

    def battery_percent(self):
        elapsed = asyncio.get_running_loop().time() - self.started
        return max(0, 100 - elapsed * 0.1)

    async def run(self):
        loop = asyncio.get_running_loop()
        last = loop.time()
        last_battery = last - 1
        last_report = last
        while True:
            await self.report_command_availability()
            if self.active is None and self.queue and not self.paused:
                task_id = self.queue.pop(0)
                await self.send("queue", {"queue": self.queue})
                command = self.commands[task_id]
                if command["name"] not in self.kind.available_commands(
                    self.position[2]
                ):
                    await self.finish(
                        task_id,
                        "failed",
                        reason="Command is unavailable in the Asset's current state",
                    )
                    continue
                if command["name"] in self.refuse:
                    await self.finish(
                        task_id, "failed", reason=self.refuse[command["name"]]
                    )
                    continue
                self.active = task_id
                await self.send("taskState", {"taskId": task_id, "state": "running"})
                self.behavior = asyncio.create_task(self.execute(command))
                await asyncio.sleep(0)
                last = loop.time()

            if (
                self.active
                and self.behavior
                and self.behavior.done()
                and not self.paused
            ):
                error = self.behavior.exception()
                if error is None:
                    await self.finish(self.active, "done")
                else:
                    reason = str(error)
                    if not _is_reason(reason):
                        reason = type(error).__name__
                    if not _is_reason(reason):
                        reason = "Command failed"
                    await self.finish(self.active, "failed", reason=reason)
                continue
            moving = self.movement is not None and not self.paused
            circling = (
                self.kind.name == "fixed-wing"
                and not moving
                and (
                    self.position[2] > 0 or self.paused or self.orbit_origin is not None
                )
            )
            if moving and self.orbit_origin is not None and self.movement:
                self.orbit_origin = None
                movement = self.movement
                movement.start = self.position
                movement.duration = max(0.05, movement.duration - movement.elapsed)
                movement.elapsed = 0
            frame = None
            interval = 0.05 if moving or circling else 0.25
            socket = self.socket
            if socket is None:
                await asyncio.sleep(interval)
            else:
                try:
                    async with asyncio.timeout(interval):
                        frame = json.loads(await socket.recv())
                except TimeoutError:
                    pass
                except ConnectionClosed:
                    self.link_closed(socket)
            now = loop.time()
            if circling:
                self.circle(now - last)
                if now - last_report >= 0.1:
                    await self.report_position()
                    last_report = now
            if moving and self.movement and self.active:
                movement = self.movement
                movement.elapsed += now - last
                fraction = min(1.0, movement.elapsed / movement.duration)
                lat, lon, alt = (
                    a + (b - a) * fraction for a, b in zip(movement.start, movement.end)
                )
                self.position = (lat, lon, alt)
                if fraction == 1.0:
                    self.position = movement.end
                if now - last_report >= 0.1 or fraction == 1.0:
                    await self.report_position()
                    last_report = now
                if fraction == 1.0:
                    if (
                        self.kind.name == "fixed-wing"
                        and self.commands.get(self.active, {}).get("name") != "land"
                    ):
                        self.orbit_origin = self.position
                        self.orbit_elapsed = 0.0
                    self.movement = None
                    self.arrived.set()
            if now - last_battery >= 0.25 and self.declares_report("battery"):
                await self.report("battery", {"percent": self.battery_percent()})
                last_battery = now
            last = now
            if frame is not None:
                if frame["kind"] == "objectStored":
                    record = frame["record"]
                    stored = self.uploads.get(record["ref"])
                    if stored is not None and not stored.done():
                        stored.set_result(record["objectId"])
                elif frame["kind"] == "welcome":
                    self.asset_id = welcome_asset_id(frame)
                elif frame["kind"] == "state":
                    await self.apply(frame["record"])
                elif frame["kind"] == "error" and frame["record"]["reasons"] in (
                    ["Core run changed"],
                    ["Unknown gateway"],
                    ["Unknown Asset"],
                    ["Unknown Task for this Asset"],
                ):
                    # A new Core run invalidates transfers already in flight.
                    if frame["record"]["reasons"] in (
                        ["Core run changed"],
                        ["Unknown gateway"],
                    ):
                        for stored in self.uploads.values():
                            if not stored.done():
                                stored.set_exception(
                                    ConnectionError("Core run changed")
                                )
                elif frame["kind"] == "error" and self.on_error is not None:
                    self.on_error(frame["record"]["reasons"])
                else:
                    raise ValueError(f"Unexpected gateway frame {frame!r}")


@asynccontextmanager
async def simulated_asset(
    link: str,
    refuse: dict[str, str] | None = None,
    *,
    overrides: dict[str, CommandOverride] | None = None,
    camera: bool = False,
    reports: list[str] | None = None,
    on_error: Callable[[list[str]], None] | None = None,
    asset_type: str = "quadcopter",
    secret: str = "",
    link_identity: str = "quad-1",
):
    kind = TYPES[asset_type]
    description = kind.description(camera=camera)
    if reports is not None:
        description["reports"] = reports
    greeting = {
        "linkIdentity": link_identity,
        "protocolVersion": VERSION,
        "secret": secret,
        "description": description,
    }
    asset = SimulatedAsset(
        link, greeting, refuse or {}, kind, overrides or {}, on_error
    )
    try:
        await asset.reconnect()
        async with asyncio.TaskGroup() as group:
            worker = group.create_task(asset.run())
            try:
                yield asset
            finally:
                worker.cancel()
    finally:
        await asset.stop_behavior()
        await asset.disconnect()
