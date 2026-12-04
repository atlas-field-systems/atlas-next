from scenarios._tasks import expect_state, expect_value, quad, task

ASSETS = "quadcopter"


async def refusal(run, reason="Scenario refused landing"):
    async with quad(run, {"land": reason}) as asset:
        takeoff = await task(run.operator, asset, {"name": "takeoff"})
        await expect_state(run.operator, takeoff, "done")
        path = await task(run.operator, asset, {"name": "land"})
        await expect_state(run.operator, path, "failed")
        await expect_value(
            run.operator,
            path,
            lambda row: row["task"]["reason"],
            reason,
            name="Core shows the refusal reason",
        )
