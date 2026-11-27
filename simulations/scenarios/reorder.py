import asyncio
import json
from uuid import uuid4

from websockets.asyncio.client import connect

from scenario import hello
from scenarios._tasks import expect_value, ids, socket_asset_id

ASSETS = "quadcopter"


async def reorder(run):
    before = await ids(run.operator)
    frame = json.loads(hello())
    frame["record"].update(linkIdentity=str(uuid4()), secret=run.secret)
    frame["record"]["description"]["commands"] = ["land"]
    async with connect(run.gateway) as socket:
        await socket.send(json.dumps(frame))
        if json.loads(await socket.recv())["kind"] != "welcome":
            raise ValueError("Expected gateway welcome")
        asset = await socket_asset_id(run.operator, before, socket)
        path = f"/assets/{asset}/queue"
        order = [
            (await run.operator.send_task(asset, {"name": "land"}))["taskId"]
            for _ in range(2)
        ]

        async def confirm(wanted):
            async with asyncio.timeout(8):
                while True:
                    frame = json.loads(await socket.recv())
                    if frame["kind"] != "state":
                        raise ValueError(f"Expected state, received {frame!r}")
                    if frame["record"]["wantedOrder"] == wanted:
                        break
            await socket.send(
                json.dumps({"kind": "queue", "record": {"queue": wanted}})
            )
            await expect_value(
                run.operator,
                path,
                lambda row: (row["queue"], row["awaitingAsset"]),
                (wanted, False),
                name="Core confirms queue order",
            )

        await confirm(order)
        wanted = list(reversed(order))
        await run.operator.request(path, {"queue": wanted}, method="PUT")
        await expect_value(
            run.operator,
            path,
            lambda row: (row["queue"], row["wanted"], row["awaitingAsset"]),
            (order, wanted, True),
            name="Core shows reordered queue awaiting confirmation",
        )
        await confirm(wanted)
