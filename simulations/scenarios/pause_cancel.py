from scenarios._tasks import expect_state, expect_value, quad, task

ASSETS = "quadcopter"


async def pause_cancel(run):
    operator = run.operator
    async with quad(run) as asset:

        def reports(picture):
            return next(
                row["reports"] for row in picture["assets"] if row["assetId"] == asset
            )

        async def pause(value):
            await operator.request(
                f"/assets/{asset}/settings", {"name": "pause", "value": value}
            )
            await expect_value(
                operator,
                "/picture",
                lambda picture: reports(picture).get("settings", {}).get("pause"),
                value,
                name="pause setting reaches requested value",
            )

        takeoff = await task(operator, asset, {"name": "takeoff"})
        await expect_state(operator, takeoff, "done")
        moving = await task(
            operator, asset, {"name": "move-to", "latitude": 0.0004, "longitude": 0}
        )
        await expect_state(operator, moving, "running")
        await pause(True)
        position = reports(await operator.picture())["position"]
        held = await task(operator, asset, {"name": "land"})
        await expect_state(operator, held, "queued")
        cancelled = await task(operator, asset, {"name": "takeoff"})
        await expect_state(operator, cancelled, "queued")
        await operator.request(cancelled + "/cancel", {})
        await expect_state(operator, cancelled, "cancelled")
        await expect_state(operator, held, "queued")
        await operator.expect(
            "Paused Asset holds position",
            lambda picture: reports(picture)["position"] == position,
        )
        await pause(False)
        await expect_state(operator, held, "done")
        await expect_state(operator, moving, "done")
