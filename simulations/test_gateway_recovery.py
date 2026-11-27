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


def test_lost_registration_reply_survives_gateway_restart(tmp_path, monkeypatch):
    accepted = tmp_path / "accepted"
    hook = tmp_path / "drop-registration.mjs"
    hook.write_text("""
import { existsSync, writeFileSync } from 'node:fs';
const send = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const response = await send(url, init);
  if (new URL(url).pathname === '/registrations' && response.status === 201 &&
      !existsSync(process.env.ACCEPTED)) {
    writeFileSync(process.env.ACCEPTED, await response.text());
    throw new TypeError('connection lost', { cause: new Error('discarded reply') });
  }
  return response;
};
""")
    monkeypatch.setenv("NODE_OPTIONS", f"--import={hook.as_uri()}")
    monkeypatch.setenv("ACCEPTED", str(accepted))

    async def scenario():
        async with core(tmp_path) as url:
            async with gateway(tmp_path, url) as link, connect(link) as socket:
                await socket.send(hello())
                assert json.loads(await socket.recv())["kind"] == "error"
            async with gateway(tmp_path, url) as link:
                async with connect(link) as socket:
                    changed = json.loads(hello())
                    changed["record"]["description"]["reports"] = []
                    await socket.send(json.dumps(changed))
                    assert (
                        "Asset description changed"
                        in json.loads(await socket.recv())["record"]["reasons"]
                    )
                async with connect(link) as socket:
                    await socket.send(hello())
                    assert json.loads(await socket.recv())["kind"] == "welcome"
                    operator = Operator(
                        url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                    )
                    (asset,) = (await operator.picture())["assets"]
                    assert (
                        asset["assetId"] == json.loads(accepted.read_text())["assetId"]
                    )

    asyncio.run(asyncio.wait_for(scenario(), 30))
