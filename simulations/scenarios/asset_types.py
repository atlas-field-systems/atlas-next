from contextlib import asynccontextmanager
from uuid import uuid4

from scenarios._tasks import expect_state, expect_value, ids, new_id, task
from simulated_asset import simulated_asset

ASSETS = "rover, sensor"


@asynccontextmanager
async def vehicle(run, kind, **options):
    before = await ids(run.operator)
    async with simulated_asset(
        run.gateway,
        asset_type=kind,
        secret=run.secret,
        link_identity=str(uuid4()),
        **options,
    ) as client:
        yield await new_id(run.operator, before), client


def row(picture, asset):
    return next(a for a in picture["assets"] if a["assetId"] == asset)


async def asset_types(run):
    operator = run.operator
    async with vehicle(run, "rover") as (rover, _):
        description = row(await operator.picture(), rover)["description"]
        assert set(description["commands"]) == {"move-to", "return-home"}
        drive = await task(
            operator,
            rover,
            {"name": "move-to", "latitude": 0, "longitude": 0.00001, "altitude": 40},
        )
        await expect_state(operator, drive, "done")
        position = row(await operator.picture(), rover)["reports"]["position"]
        assert position["longitude"] == 0.00001 and position["altitude"] == 0
    async with vehicle(run, "sensor") as (sensor, client):
        assert row(await operator.picture(), sensor)["description"]["commands"] == []
        await client.send(
            "observation", {"description": "Rain", "latitude": 0, "longitude": 0}
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: any(o["assetId"] == sensor for o in p["observations"]),
            True,
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: (
                row(p, sensor)["reports"].get("battery", {}).get("percent", 100) < 100
            ),
            True,
        )
        position = row(await operator.picture(), sensor)["reports"]["position"]
        assert (position["latitude"], position["longitude"], position["altitude"]) == (
            0,
            0,
            0,
        )
