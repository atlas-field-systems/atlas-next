import asyncio
import json
from uuid import uuid4

from websockets.asyncio.client import ClientConnection, connect

from runner import Run
from scenario import hello
from scenarios._tasks import ids, socket_asset_id

ASSETS = "quadcopter"


async def report(socket: ClientConnection, kind: str, payload: dict):
    await socket.send(
        json.dumps({"kind": "report", "record": {"kind": kind, "payload": payload}})
    )


async def fly(socket: ClientConnection):
    await report(socket, "setting", {"name": "pause", "value": False})
    clock = asyncio.get_running_loop()
    start = clock.time()
    while True:
        seconds = clock.time() - start
        await report(
            socket,
            "position",
            {
                "latitude": 0,
                "longitude": (seconds * 0.0001 + 180) % 360 - 180,
                "altitude": 10,
                "heading": 90,
            },
        )
        await report(socket, "battery", {"percent": max(0, 100 - seconds * 0.1)})
        await asyncio.sleep(0.1)


async def flight(run: Run):
    before = await ids(run.operator)
    frame = json.loads(hello())
    frame["record"].update(linkIdentity=str(uuid4()), secret=run.secret)
    async with connect(run.gateway) as socket:
        await socket.send(json.dumps(frame))
        for kind in ("welcome", "state"):
            frame = json.loads(await socket.recv())
            if frame["kind"] != kind:
                raise ValueError(f"Expected gateway {kind}, received {frame!r}")
        asset_id = await socket_asset_id(run.operator, before, socket)

        def reports(picture):
            return next(
                a["reports"] for a in picture["assets"] if a["assetId"] == asset_id
            )

        flying = asyncio.create_task(fly(socket))
        try:
            await run.operator.expect(
                "flight reports position, battery and pause setting",
                lambda p: (
                    {"position", "battery"} <= reports(p).keys()
                    and reports(p).get("settings") == {"pause": False}
                ),
                timeout=10,
            )
            initial = reports(await run.operator.picture())
            await run.operator.expect(
                "longitude increases while battery drains",
                lambda p: (
                    reports(p)["position"]["longitude"]
                    > initial["position"]["longitude"]
                    and reports(p)["battery"]["percent"] < initial["battery"]["percent"]
                ),
                timeout=10,
            )
        finally:
            flying.cancel()
            try:
                await flying
            except asyncio.CancelledError:
                pass
