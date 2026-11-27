import asyncio
import json
from uuid import uuid4

from websockets.asyncio.client import connect

from scenario import hello

ASSETS = "quadcopter"


async def registration(run, expected_type="quadcopter"):
    before = {asset["assetId"] for asset in (await run.operator.picture())["assets"]}
    frame = json.loads(hello())
    frame["record"].update(linkIdentity=str(uuid4()), secret=run.secret)
    async with connect(run.gateway) as socket:
        await socket.send(json.dumps(frame))
        async with asyncio.timeout(10):
            for kind in ("welcome", "state"):
                reply = json.loads(await socket.recv())
                if reply["kind"] != kind:
                    raise ValueError(f"Expected {kind}, received {reply}")
        await run.operator.expect(
            f"new {expected_type} registered",
            lambda picture: any(
                asset["assetId"] not in before
                and asset["description"]["type"] == expected_type
                for asset in picture["assets"]
            ),
        )
