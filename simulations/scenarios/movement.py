from scenarios._tasks import expect_state, quad, task

ASSETS = "quadcopter"


async def movement(run):
    async with quad(run) as asset:
        for command in [
            {"name": "takeoff"},
            {"name": "move-to", "latitude": 0.00001, "longitude": 0.00001},
        ]:
            path = await task(run.operator, asset, command)
            await expect_state(run.operator, path, "done")
        await run.operator.expect(
            "Asset reached the requested destination",
            lambda picture: any(
                row["assetId"] == asset
                and row["reports"]["position"]["latitude"] == 0.00001
                and row["reports"]["position"]["longitude"] == 0.00001
                and row["reports"]["position"]["altitude"] > 0
                for row in picture["assets"]
            ),
        )
