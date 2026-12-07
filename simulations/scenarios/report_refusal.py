import asyncio

from scenario import point_observation
from scenarios._tasks import expect_state, expect_value, registered_asset, task

ASSETS = "quadcopter and sensor"


async def report_refusal(run):
    reasons = asyncio.Queue[list[str]]()
    denied = point_observation("Meadow", 42, -73, "camera")
    async with registered_asset(
        run,
        "quadcopter",
        reports=["position", "battery", "setting"],
        on_error=reasons.put_nowait,
    ) as (asset_id, asset):
        for kind, value, reason in (
            ("battery", {"percent": 101}, "/percent must be <= 100"),
            (
                "camera",
                {"bearing": 0, "elevation": 0, "fovX": 60, "fovY": 45},
                "Unsupported report kind",
            ),
        ):
            await asset.report(kind, value)
            reply = await asyncio.wait_for(reasons.get(), 5)
            run.operator.check(f"Gateway refuses the {kind} report", reply == [reason])

        await asset.observe(denied)
        reply = await asyncio.wait_for(reasons.get(), 5)
        run.operator.check(
            "Gateway refuses the undeclared Observation",
            reply == ["Unsupported report kind"],
        )

        await expect_state(
            run.operator,
            await task(run.operator, asset_id, {"name": "takeoff"}),
            "done",
        )
        await expect_value(
            run.operator,
            f"/assets/{asset_id}",
            lambda row: row["reports"].get("position", {}).get("altitude"),
            10,
            name="The same Asset still reports its position after the refusals",
        )

    async with registered_asset(run, "sensor") as (sensor_id, sensor):
        accepted = point_observation("Rain", 42, -73, "other")
        await sensor.observe(accepted)
        await run.operator.expect(
            "The shared picture shows the declared Observation",
            lambda p: any(
                row["assetId"] == sensor_id and row["payload"] == accepted
                for row in p["observations"]
            ),
            timeout=8,
        )
        run.operator.check(
            "The shared picture omits the refused Observation",
            all(
                row["assetId"] != asset_id
                for row in (await run.operator.picture())["observations"]
            ),
        )
