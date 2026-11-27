import asyncio
import json
from uuid import uuid4

from websockets.asyncio.client import ClientConnection, connect

from runner import Run
from scenario import hello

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
    before = {asset["assetId"] for asset in (await run.operator.picture())["assets"]}
    frame = json.loads(hello())
    frame["record"].update(linkIdentity=str(uuid4()), secret=run.secret)
    async with connect(run.gateway) as socket:
        await socket.send(json.dumps(frame))
        assert json.loads(await socket.recv())["kind"] == "welcome"
        assert json.loads(await socket.recv())["kind"] == "state"
        (asset_id,) = {
            asset["assetId"] for asset in (await run.operator.picture())["assets"]
        } - before
        async with asyncio.timeout(10), asyncio.TaskGroup() as group:
            flying = group.create_task(fly(socket))
            initial = None
            while True:
                assets = (await run.operator.picture())["assets"]
                reports = next(
                    asset["reports"] for asset in assets if asset["assetId"] == asset_id
                )
                if "battery" in reports and reports.get("settings") == {"pause": False}:
                    if initial is None:
                        initial = reports
                    elif (
                        reports["position"]["longitude"]
                        > initial["position"]["longitude"]
                        and reports["battery"]["percent"]
                        < initial["battery"]["percent"]
                    ):
                        break
                await asyncio.sleep(0.05)
            flying.cancel()
