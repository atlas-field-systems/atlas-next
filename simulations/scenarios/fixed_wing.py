from scenarios._tasks import expect_state, expect_value, task
from scenarios.asset_types import row, vehicle

ASSETS = "fixed-wing, quadcopter"


async def fixed_wing(run):
    operator = run.operator
    async with (
        vehicle(run, "fixed-wing") as (wing, _),
        vehicle(run, "quadcopter") as (quad, _),
    ):
        destination = {
            "name": "move-to",
            "latitude": 0.0005,
            "longitude": 0,
            "altitude": 10,
        }
        slower = await task(operator, quad, destination)
        faster = await task(operator, wing, destination)
        await expect_state(operator, faster, "done")
        assert (await operator.request(slower))["task"]["state"] == "running"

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
