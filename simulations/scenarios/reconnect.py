import asyncio
import json

from scenarios._tasks import expect_state, expect_value, registered_asset, task

ASSETS = "rover"


async def reconnect(run):
    operator = run.operator
    async with registered_asset(run, "rover") as (asset_id, rover):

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
        # Keep the link down long enough for the rover's 11 m drive at 5 m/s.
        await asyncio.sleep(3)
        assert asset(await operator.picture())["reports"]["position"] == last_position
        row = await operator.request(path)
        assert row["stale"] and row["task"]["state"] == "running"

        async with operator.events() as events:
            await rover.reconnect()
            async with asyncio.timeout(8):
                while True:
                    event = json.loads(await events.recv())
                    if (
                        event.get("assetId") == asset_id
                        and event.get("kind") == "position"
                    ):
                        assert event["payload"]["latitude"] == destination
                        break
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
