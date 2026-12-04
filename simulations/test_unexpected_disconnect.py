import asyncio
import ssl
from contextlib import AsyncExitStack
from urllib.parse import urlsplit

from operator_client import Operator
from scenario import core, gateway
from scenarios._tasks import expect_state, task
from simulated_asset import simulated_asset


def test_gateway_shutdown_during_simulated_task(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, AsyncExitStack() as services:
            link = await services.enter_async_context(gateway(tmp_path, url))
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            gateway_stopped = asyncio.Event()

            async def move_after_shutdown(asset, command, builtin):
                await gateway_stopped.wait()
                return builtin(command)

            async with simulated_asset(
                link, asset_type="rover", overrides={"move-to": move_after_shutdown}
            ) as rover:
                (asset,) = (await operator.picture())["assets"]
                path = await task(
                    operator,
                    asset["assetId"],
                    {"name": "move-to", "latitude": 0.00005, "longitude": 0},
                )
                await expect_state(operator, path, "running")
                await services.aclose()
                gateway_stopped.set()
                task_id = path.rsplit("/", 1)[1]
                async with asyncio.timeout(5):
                    while (
                        rover.pending_task_states.get(task_id, {}).get("state")
                        != "done"
                    ):
                        await asyncio.sleep(0.05)
                assert rover.position[0] == 0.00005
                async with gateway(tmp_path, url, port=urlsplit(link).port):
                    await rover.reconnect()
                    await expect_state(operator, path, "done")
                    (returned,) = (await operator.picture())["assets"]
                    assert returned["assetId"] == asset["assetId"]
                    assert returned["reports"]["position"]["latitude"] == 0.00005

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_simulated_asset_accepts_tasks_after_core_restarts(tmp_path):
    from scenario import process

    async def scenario():
        async with AsyncExitStack() as clients:
            async with core(tmp_path) as url:
                operator = Operator(
                    url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                )
                link = await clients.enter_async_context(gateway(tmp_path, url))
                rover = await clients.enter_async_context(
                    simulated_asset(link, asset_type="rover")
                )
                (original,) = (await operator.picture())["assets"]
                assert rover.new_observation_thread() == original["assetId"] + ".1"
                path = await task(
                    operator,
                    original["assetId"],
                    {"name": "move-to", "latitude": 0.00005, "longitude": 0},
                )
                await expect_state(operator, path, "running")

                async def pause(asset_id, value):
                    await operator.request(
                        f"/assets/{asset_id}/settings",
                        {"name": "pause", "value": value},
                    )

                def paused(value):
                    return lambda p: any(
                        a["inContact"]
                        and a["reports"].get("settings", {}).get("pause") is value
                        for a in p["assets"]
                    )

                await pause(original["assetId"], True)
                await operator.expect("original paused", paused(True), timeout=8)
            async with asyncio.TaskGroup() as group:
                recovered = group.create_task(
                    operator.expect(
                        "fresh Core sees paused rover", paused(True), timeout=12
                    )
                )
                await asyncio.sleep(0.75)
                await clients.enter_async_context(
                    process(
                        "simulations/open-core.mjs", tmp_path, str(urlsplit(url).port)
                    )
                )
                await recovered
                (fresh,) = (await operator.picture())["assets"]
                assert rover.new_observation_thread() == fresh["assetId"] + ".2"
                await pause(fresh["assetId"], False)
                await operator.expect("rover resumes", paused(False), timeout=8)
                assert fresh["assetId"] != original["assetId"]
                path = await task(operator, fresh["assetId"], {"name": "return-home"})
                await expect_state(operator, path, "done")

    asyncio.run(asyncio.wait_for(scenario(), 30))
