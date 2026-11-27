import asyncio
import json
from pathlib import Path

from websockets.asyncio.client import ClientConnection, connect

from scenario import hello, picture, run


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


async def flight(url: str, link: str, directory: Path):
    async with connect(link) as socket:
        await socket.send(hello())
        assert json.loads(await socket.recv())["kind"] == "welcome"
        assert json.loads(await socket.recv())["kind"] == "state"
        async with asyncio.TaskGroup() as group:
            flying = group.create_task(fly(socket))
            initial = None
            while True:
                reports = picture(url, directory)["assets"][0]["reports"]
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


if __name__ == "__main__":
    asyncio.run(run(flight))
