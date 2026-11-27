from uuid import uuid4

from websockets.asyncio.client import connect

from scenario import handshake, hello
from scenarios._tasks import ids, socket_asset_id

ASSETS = "quadcopter"


async def registration(run, expected_type="quadcopter"):
    before = await ids(run.operator)
    async with connect(run.gateway) as socket:
        await handshake(socket, hello(identity=str(uuid4()), secret=run.secret))
        asset_id = await socket_asset_id(run.operator, before, socket)
        await run.operator.expect(
            f"new {expected_type} registered",
            lambda picture: any(
                asset["assetId"] == asset_id
                and asset["description"]["type"] == expected_type
                for asset in picture["assets"]
            ),
        )
