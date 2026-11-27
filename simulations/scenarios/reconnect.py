import asyncio
from uuid import uuid4

from scenarios._tasks import expect_state, expect_value, ids, new_id, task
from simulated_asset import simulated_asset

ASSETS = "rover"


async def reconnect(run):
    operator = run.operator
    before = await ids(operator)
    async with simulated_asset(
        run.gateway, asset_type="rover", secret=run.secret, link_identity=str(uuid4())
    ) as rover:
        asset_id = await new_id(operator, before)

        def asset(picture):
            return next(a for a in picture["assets"] if a["assetId"] == asset_id)

        destination = 0.0001
        path = await task(
            operator,
            asset_id,
            {"name": "move-to", "latitude": destination, "longitude": 0},
        )
        await expect_state(operator, path, "running")
        await rover.disconnect()
        await expect_value(operator, "/picture", lambda p: asset(p)["inContact"], False)
        last_position = asset(await operator.picture())["reports"]["position"]
        assert last_position["latitude"] < destination
        async with asyncio.timeout(8):
            while rover.position[0] != destination:
                await asyncio.sleep(0.05)
        assert asset(await operator.picture())["reports"]["position"] == last_position
        row = await operator.request(path)
        assert row["stale"] and row["task"]["state"] == "running"

        await rover.reconnect()
        await expect_value(
            operator,
            path,
            lambda r: (r.get("stale", False), r["task"]["state"]),
            (False, "done"),
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: (
                asset(p)["inContact"],
                asset(p)["reports"]["position"]["latitude"],
            ),
            (True, destination),
        )
