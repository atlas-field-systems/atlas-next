import asyncio
import json
import ssl
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from websockets.asyncio.client import connect

from operator_client import Operator
from scenario import core, gateway, handshake, hello


@asynccontextmanager
async def delayed_core(url):
    # Forward TLS unchanged. Pause only Core-to-gateway traffic so the
    # Operator can still submit requests directly to Core.
    allow = asyncio.Event()
    allow.set()
    waiting = asyncio.Event()

    async def relay(reader, writer):
        upstream, outbound = await asyncio.open_connection(
            "127.0.0.1", urlsplit(url).port
        )

        async def forward(source, destination, downstream):
            try:
                while data := await source.read(65536):
                    if downstream and not allow.is_set():
                        waiting.set()
                        await allow.wait()
                    destination.write(data)
                    await destination.drain()
            except ConnectionError:
                pass
            finally:
                destination.close()

        await asyncio.gather(
            forward(reader, outbound, False), forward(upstream, writer, True)
        )

    async with await asyncio.start_server(relay, "127.0.0.1", 0) as proxy:
        port = proxy.sockets[0].getsockname()[1]
        try:
            yield f"https://127.0.0.1:{port}", allow, waiting
        finally:
            allow.set()


def test_connected_asset_receives_overlapping_pause_changes_in_order(tmp_path):
    async def scenario():
        async with (
            core(tmp_path) as url,
            delayed_core(url) as (proxied_url, allow, waiting),
            gateway(tmp_path, proxied_url) as link,
        ):
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            async with connect(link) as asset:
                await handshake(asset, hello())
                (registered,) = (await operator.picture())["assets"]
                path = "/assets/" + registered["assetId"] + "/settings"

                async def expect_state(paused):
                    assert json.loads(await asyncio.wait_for(asset.recv(), 4)) == {
                        "kind": "state",
                        "record": {
                            "wantedOrder": [],
                            "tasks": [],
                            "settings": [{"name": "pause", "value": paused}],
                        },
                    }

                await operator.request(path, {"name": "pause", "value": False})
                await expect_state(False)
                allow.clear()
                try:
                    await operator.request(path, {"name": "pause", "value": True})
                    await asyncio.wait_for(waiting.wait(), 4)
                    await operator.request(path, {"name": "pause", "value": False})
                finally:
                    allow.set()
                await expect_state(True)
                await expect_state(False)

    asyncio.run(scenario())


def test_asset_waits_for_initial_picture_before_welcome(tmp_path, monkeypatch):
    held = tmp_path / "picture"
    hook = tmp_path / "hold-picture.mjs"
    hook.write_text("""
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { WebSocket } = createRequire(process.argv[1])('ws');
const emit = WebSocket.prototype.emit;
WebSocket.prototype.emit = function(event, ...args) {
  if (event === 'message' && this.url && new URL(this.url).searchParams.get('stream') === 'picture') {
    const frame = JSON.parse(args[0].toString());
    if (frame.assets?.length || frame.changed?.assets?.length) writeFileSync(process.env.HELD, '');
    return false;
  }
  return emit.call(this, event, ...args);
};
""")

    async def scenario():
        async with core(tmp_path) as url:
            monkeypatch.setenv("NODE_OPTIONS", f"--import={hook.as_uri()}")
            monkeypatch.setenv("HELD", str(held))
            async with gateway(tmp_path, url) as link, connect(link) as asset:
                await asset.send(hello())
                while not held.exists():
                    await asyncio.sleep(0.01)
                # Core registered the Asset, but the gateway has yet to receive its state.
                await asset.send(json.dumps({"kind": "queue", "record": {"queue": []}}))
                assert json.loads(await asset.recv()) == {
                    "kind": "error",
                    "record": {"reasons": ["Unexpected frame before welcome"]},
                }

    asyncio.run(asyncio.wait_for(scenario(), 15))
