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
        async with operator.picture_updates() as updates:
            for asset in (quad, wing):
                takeoff = await task(operator, asset, {"name": "takeoff"})
                await expect_state(operator, takeoff, "done")
            slower = await operator.send_task(quad, destination)
            faster = await operator.send_task(wing, destination)
            slower_id, faster_id = slower["taskId"], faster["taskId"]

            def arrivals(picture):
                return {
                    row["task"]["taskId"]
                    for row in picture["tasks"]
                    if row["task"]["state"] == "done"
                    and row["task"]["taskId"] in (slower_id, faster_id)
                }

            first = await operator.expect(
                "arrival reported by Core", arrivals, updates=updates, timeout=8
            )
            operator.check("fixed-wing arrives first", arrivals(first) == {faster_id})
            await operator.expect(
                "quadcopter arrives second",
                lambda p: slower_id in arrivals(p),
                updates=updates,
                timeout=8,
            )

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
                name="fixed-wing changes course",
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
            name="fixed-wing reports pause",
        )
        await expect_turn()
        operator.check(
            "paused return remains running",
            (await operator.request(returning))["task"]["state"] == "running",
        )
        await operator.request(
            f"/assets/{wing}/settings", {"name": "pause", "value": False}
        )
        await expect_state(operator, returning, "done")
