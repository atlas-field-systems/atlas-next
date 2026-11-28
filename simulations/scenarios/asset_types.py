from scenarios._tasks import expect_state, expect_value, registered_asset, task

ASSETS = "rover, sensor"


def row(picture, asset):
    return next(a for a in picture["assets"] if a["assetId"] == asset)


async def asset_types(run):
    operator = run.operator
    async with registered_asset(run, "rover") as (rover, _):
        description = row(await operator.picture(), rover)["description"]
        operator.check(
            "rover advertises driving commands",
            set(description["commands"]) == {"move-to", "return-home"},
        )
        drive = await task(
            operator,
            rover,
            {"name": "move-to", "latitude": 0, "longitude": 0.00001, "altitude": 40},
        )
        await expect_state(operator, drive, "done")
        position = row(await operator.picture(), rover)["reports"]["position"]
        operator.check(
            "rover reaches destination at ground level",
            position["longitude"] == 1e-05 and position["altitude"] == 0,
        )
    async with registered_asset(run, "sensor") as (sensor, client):
        operator.check(
            "sensor advertises no commands",
            row(await operator.picture(), sensor)["description"]["commands"] == [],
        )
        await client.send(
            "observation", {"description": "Rain", "latitude": 0, "longitude": 0}
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: any(o["assetId"] == sensor for o in p["observations"]),
            True,
            name="Core receives sensor observation",
        )
        initial = row(await operator.picture(), sensor)["reports"]["battery"]["percent"]
        await operator.expect(
            "sensor battery drains",
            lambda p: row(p, sensor)["reports"]["battery"]["percent"] < initial,
            timeout=8,
        )
        position = row(await operator.picture(), sensor)["reports"]["position"]
        operator.check(
            "sensor remains at origin",
            (position["latitude"], position["longitude"], position["altitude"])
            == (0, 0, 0),
        )
