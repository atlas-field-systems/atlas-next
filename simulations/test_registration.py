import asyncio
import json
import ssl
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
                (original,) = picture(url, tmp_path)["assets"]
            async with gateway(tmp_path, url) as link:
                await registration(url, link, tmp_path)
                (returned,) = picture(url, tmp_path)["assets"]
                assert returned["assetId"] == original["assetId"]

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


def test_headless_registers_saved_assets_in_fresh_run(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            await registration(url, link, tmp_path)
            (original,) = picture(url, tmp_path)["assets"]
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            (fresh,) = picture(url, tmp_path)["assets"]
            assert fresh["assetId"] != original["assetId"]
            assert fresh["description"] == original["description"]
            await registration(url, link, tmp_path)
            (returned,) = picture(url, tmp_path)["assets"]
            assert returned["assetId"] == fresh["assetId"]

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_live_gateway_rejoins_restarted_core(tmp_path):
    from urllib.parse import urlsplit

    from scenario import process

    async def scenario():
        async with AsyncExitStack() as stack:
            async with core(tmp_path) as url:
                port = urlsplit(url).port
                link = await stack.enter_async_context(gateway(tmp_path, url))
                socket = await stack.enter_async_context(connect(link))
                await socket.send(hello())
                assert json.loads(await socket.recv())["kind"] == "welcome"
                assert json.loads(await socket.recv())["kind"] == "state"
                (original,) = picture(url, tmp_path)["assets"]
                async with connect(link) as departing:
                    await departing.send(hello(identity="departing"))
                    assert json.loads(await departing.recv())["kind"] == "welcome"
            await socket.send(
                json.dumps(
                    {
                        "kind": "report",
                        "record": {"kind": "battery", "payload": {"percent": 35}},
                    }
                )
            )
            async with process("simulations/open-core.mjs", tmp_path, str(port)):
                while True:
                    assets = picture(url, tmp_path)["assets"]
                    if {a["inContact"] for a in assets} == {True, False}:
                        break
                    await asyncio.sleep(0.05)
                returned = next(asset for asset in assets if asset["inContact"])
                assert returned["assetId"] != original["assetId"]
                assert returned["description"] == original["description"]
                await socket.send(
                    json.dumps(
                        {
                            "kind": "report",
                            "record": {"kind": "battery", "payload": {"percent": 34}},
                        }
                    )
                )
                async with connect(
                    url.replace("https:", "wss:") + "/events?after=0",
                    ssl=ssl.create_default_context(cafile=tmp_path / "cert.pem"),
                    additional_headers={"atlas-protocol-version": VERSION},
                ) as events:
                    async for message in events:
                        event = json.loads(message)
                        if event.get("kind") == "battery":
                            assert event["payload"] == {"percent": 34}
                            break
                    else:
                        raise AssertionError("Missing fresh-run report")

    asyncio.run(asyncio.wait_for(scenario(), 30))
