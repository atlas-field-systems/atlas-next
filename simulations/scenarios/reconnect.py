import asyncio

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
        await expect_value(
            operator,
            "/picture",
            lambda p: asset(p)["inContact"],
            False,
            name="Core loses contact with rover",
        )
        last_position = asset(await operator.picture())["reports"]["position"]
        operator.check(
            "contact lost before arrival", last_position["latitude"] < destination
        )
        # Keep the link down long enough for the rover's 11 m drive at 5 m/s.
        await asyncio.sleep(3)
        operator.check(
            "last known position stays fixed",
            asset(await operator.picture())["reports"]["position"] == last_position,
        )
        row = await operator.request(path)
        operator.check(
            "disconnected task is stale and running",
            row["stale"] and row["task"]["state"] == "running",
        )

        async with operator.events() as events:
            await rover.reconnect()
            event = await operator.next_event(
                "Core receives reconnected position",
                events,
                lambda e: e.get("assetId") == asset_id and e.get("kind") == "position",
            )
            operator.check(
                "first reconnected position is the destination",
                event["payload"]["latitude"] == destination,
            )
        await expect_value(
            operator,
            path,
            lambda r: (r.get("stale", False), r["task"]["state"]),
            (False, "done"),
            name="reconnected task completes and is current",
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: (
                asset(p)["inContact"],
                asset(p)["reports"]["position"]["latitude"],
            ),
            (True, destination),
            name="reconnected rover reports destination",
        )
