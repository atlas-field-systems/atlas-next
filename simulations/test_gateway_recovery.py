import asyncio
import json
import ssl
from contextlib import AsyncExitStack

from websockets.asyncio.client import connect

from operator_client import Operator
from scenario import core, gateway, hello
from scenarios._tasks import expect_value


def test_restarted_gateway_clears_contact_before_assets_return(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, AsyncExitStack() as clients:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            async with gateway(tmp_path, url) as link:
                socket = await clients.enter_async_context(connect(link))
                await socket.send(hello())
                assert json.loads(await socket.recv())["kind"] == "welcome"
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: [a["inContact"] for a in picture["assets"]],
                    [True],
                )
                (original,) = (await operator.picture())["assets"]
            async with gateway(tmp_path, url):
                (restored,) = (await operator.picture())["assets"]
                assert restored["assetId"] == original["assetId"]
                assert restored["inContact"] is False

    asyncio.run(asyncio.wait_for(scenario(), 30))
