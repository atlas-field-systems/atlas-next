import asyncio
import json
from contextlib import AsyncExitStack

from websockets.asyncio.client import connect

from scenario import VERSION, core, gateway, hello, picture, registration, run


def test_quadcopter_registers():
    asyncio.run(run(registration))


def test_gateway_restart_keeps_identity(tmp_path):
    async def scenario():
        async with core(tmp_path) as url:
            async with gateway(tmp_path, url) as link:
                await registration(url, link, tmp_path)
                original = picture(url, tmp_path)
            async with gateway(tmp_path, url) as link:
                await registration(url, link, tmp_path)
                assert picture(url, tmp_path) == original

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_version_refused_without_core(tmp_path):
    async def scenario():
        async with AsyncExitStack() as stack:
            async with core(tmp_path) as url:
                link = await stack.enter_async_context(gateway(tmp_path, url))
            async with connect(link) as socket:
                await socket.send(hello("wrong"))
                assert json.loads(await socket.recv()) == {
                    "kind": "error",
                    "record": {
                        "reasons": [
                            f"Asset Protocol version mismatch: expected {VERSION}, received wrong"
                        ]
                    },
                }
                await socket.wait_closed()

    asyncio.run(asyncio.wait_for(scenario(), 30))
