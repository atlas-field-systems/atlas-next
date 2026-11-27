import asyncio
import json

from scenarios._tasks import expect_state, expect_value, registered_asset, task
from scenarios.asset_types import row

ASSETS = "fixed-wing, quadcopter"


async def fixed_wing(run):
    operator = run.operator
    async with (
        registered_asset(run, "fixed-wing") as (wing, _),
        registered_asset(run, "quadcopter") as (quad, _),
    ):
        destination = {
            "name": "move-to",
            "latitude": 0.0005,
            "longitude": 0,
            "altitude": 10,
        }
        async with operator.events() as events, asyncio.timeout(8):
            slower = await operator.send_task(quad, destination)
            faster = await operator.send_task(wing, destination)
            arrivals = []
            while len(arrivals) < 2:
                event = json.loads(await events.recv())
                if (
                    event.get("type") == "task"
                    and event.get("taskId") in (faster["taskId"], slower["taskId"])
                    and event.get("state") == "done"
                ):
                    arrivals.append(event["taskId"])
            assert arrivals == [faster["taskId"], slower["taskId"]]

        def position(picture):
            return row(picture, wing)["reports"]["position"]

        async def expect_turn():
            initial = position(await operator.picture())
            await expect_value(
                operator,
                "/picture",
                lambda p: (
                    position(p)["heading"] != initial["heading"]
                    and position(p)["longitude"] != initial["longitude"]
                ),
                True,
            )

        await expect_turn()
        returning = await task(operator, wing, {"name": "return-home"})
        await expect_state(operator, returning, "running")
        await operator.request(
            f"/assets/{wing}/settings", {"name": "pause", "value": True}
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: row(p, wing)["reports"].get("settings", {}).get("pause"),
            True,
        )
        await expect_turn()
        assert (await operator.request(returning))["task"]["state"] == "running"
        await operator.request(
            f"/assets/{wing}/settings", {"name": "pause", "value": False}
        )
        await expect_state(operator, returning, "done")
