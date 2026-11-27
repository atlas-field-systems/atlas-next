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
            async with simulated_asset(link, asset_type="rover") as rover:
                (asset,) = (await operator.picture())["assets"]
                path = await task(
                    operator,
                    asset["assetId"],
                    {"name": "move-to", "latitude": 0.00005, "longitude": 0},
                )
                await expect_state(operator, path, "running")
                await services.aclose()
                await asyncio.sleep(2)
                async with gateway(tmp_path, url, port=urlsplit(link).port):
                    await rover.reconnect()
                    await expect_state(operator, path, "done")
                    (returned,) = (await operator.picture())["assets"]
                    assert returned["assetId"] == asset["assetId"]
                    assert returned["reports"]["position"]["latitude"] == 0.00005

    asyncio.run(asyncio.wait_for(scenario(), 30))
