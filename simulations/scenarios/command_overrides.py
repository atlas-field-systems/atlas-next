from scenarios._tasks import expect_state, registered_asset, task
from scenarios.asset_types import row
from simulated_asset import Movement

ASSETS = "2 quadcopters"


async def command_overrides(run):
    def replacement(asset, command, builtin):
        return Movement(asset.position, (0, 0, 3), 0.1)

    def wrapper(asset, command, builtin):
        flight = builtin(command)
        lat, lon, altitude = flight.end
        flight.end = (lat, lon, altitude + 2)
        return flight

    operator = run.operator
    async with (
        registered_asset(run, "quadcopter", overrides={"takeoff": replacement}) as (
            first,
            _,
        ),
        registered_asset(run, "quadcopter", overrides={"takeoff": wrapper}) as (
            second,
            _,
        ),
    ):
        for asset, altitude in [(first, 3), (second, 12)]:
            path = await task(operator, asset, {"name": "takeoff"})
            await expect_state(operator, path, "done")
            assert (
                row(await operator.picture(), asset)["reports"]["position"]["altitude"]
                == altitude
            )
