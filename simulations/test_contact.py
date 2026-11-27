import asyncio
import json
import ssl

from websockets.asyncio.client import connect

from operator_client import Operator
from runner import Run, execute
from scenario import core, gateway, hello
from scenarios._tasks import expect_value
from scenarios.contact import contact
from scenarios.reconnect import reconnect


def test_quiet_socket_and_return(tmp_path):
    async def scenario():
        async with (
            core(tmp_path) as url,
            gateway(tmp_path, url, toleranceMs=300) as link,
        ):
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            await contact(Run(operator, link, ""), timeout=4)

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_socket_replacement(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            async with connect(link) as first, connect(link) as second:
                for socket in (first, second):
                    await socket.send(hello())
                    assert json.loads(await socket.recv())["kind"] == "welcome"
                await asyncio.wait_for(first.wait_closed(), 2)
                await expect_value(
                    operator,
                    "/picture",
                    lambda p: [a["inContact"] for a in p["assets"]],
                    [True],
                )
            await expect_value(
                operator,
                "/picture",
                lambda p: [a["inContact"] for a in p["assets"]],
                [False],
            )

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_offline_progress_and_reconnect():
    asyncio.run(asyncio.wait_for(execute(reconnect, {}), 30))
