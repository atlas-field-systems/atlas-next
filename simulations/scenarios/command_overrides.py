from scenarios._tasks import expect_state, registered_asset, task
from scenarios.asset_types import row
from simulated_asset import Movement

ASSETS = "2 quadcopters"


async def command_overrides(run):
    def replacement(asset, command, builtin):
        return Movement(asset.position, (0, 0, 3), 0.1)

    async def wrapper(asset, command, builtin):
        flight = builtin(command)
        lat, lon, altitude = flight.end
        flight.end = (lat, lon, altitude + 2)
        await asset.move(flight)

    async def failed_landing(asset, command, builtin):
        descent = builtin(command)
        descent.end = (*descent.end[:2], asset.position[2] / 2)
        await asset.move(descent)
        raise RuntimeError("Landing interrupted")

    operator = run.operator
    async with (
        registered_asset(run, "quadcopter", overrides={"takeoff": replacement}) as (
            first,
            _,
        ),
        registered_asset(
            run, "quadcopter", overrides={"takeoff": wrapper, "land": failed_landing}
        ) as (
            second,
            _,
        ),
    ):
        for asset, altitude in [(first, 3), (second, 12)]:
            path = await task(operator, asset, {"name": "takeoff"})
            await expect_state(operator, path, "done")
            operator.check(
                "override reaches requested altitude",
                row(await operator.picture(), asset)["reports"]["position"]["altitude"]
                == altitude,
            )
        path = await task(operator, second, {"name": "land"})
        await expect_state(operator, path, "running")
        await expect_state(operator, path, "failed")
