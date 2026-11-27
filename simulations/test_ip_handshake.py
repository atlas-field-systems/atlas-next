import asyncio
import json

from websockets.asyncio.client import connect

from scenario import core, gateway, hello


def test_empty_gateway_secret_accepts_asset_secret(tmp_path):
    async def scenario():
        async with (
            core(tmp_path) as url,
            gateway(tmp_path, url) as link,
            connect(link) as socket,
        ):
            frame = json.loads(hello())
            frame["record"]["secret"] = "configured-on-asset"
            await socket.send(json.dumps(frame))
            assert json.loads(await socket.recv())["kind"] == "welcome"

    asyncio.run(asyncio.wait_for(scenario(), 30))


async def assert_refused(socket, reason):
    frame = json.loads(await socket.recv())
    assert frame["kind"] == "error"
    assert any(reason in item for item in frame["record"]["reasons"])
    await socket.wait_closed()


def test_frame_while_hello_pending(tmp_path):
    async def scenario():
        async with (
            core(tmp_path) as url,
            gateway(tmp_path, url) as link,
            connect(link) as socket,
        ):
            await socket.send(hello())
            await socket.send('{"kind":"report","record":{}}')
            await assert_refused(socket, "welcome")

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_refusal_reasons(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url, "shared") as link:
            frame = json.loads(hello())
            async with connect(link) as socket:
                await socket.send(json.dumps(frame))
                await assert_refused(socket, "secret")
            async with connect(link) as socket:
                await socket.send('{"kind":"report","record":{}}')
                await assert_refused(socket, "hello")
            record = frame["record"]
            record["secret"] = "shared"
            async with connect(link) as socket:
                await socket.send(json.dumps(frame))
                assert json.loads(await socket.recv())["kind"] == "welcome"
            record["description"]["type"] = "sensor"
            async with connect(link) as socket:
                await socket.send(json.dumps(frame))
                await assert_refused(socket, "description changed")
            del record["description"]["type"]
            async with connect(link) as socket:
                await socket.send(json.dumps(frame))
                await assert_refused(socket, "type")

    asyncio.run(asyncio.wait_for(scenario(), 30))
