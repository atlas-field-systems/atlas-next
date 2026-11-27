import asyncio
import json
import ssl
from urllib.parse import urlsplit

from websockets.asyncio.client import connect

from scenario import VERSION, core, gateway, hello


def test_outage_replays_asset_frames_and_contact_in_order(tmp_path):
    async def scenario():
        async with core(tmp_path) as url:
            upstream_port = urlsplit(url).port
            clients = set()
            online = True
            offline_request = asyncio.Event()

            async def proxy(reader, writer):
                if not online:
                    offline_request.set()
                    writer.close()
                    return
                upstream, peer = await asyncio.open_connection(
                    "127.0.0.1", upstream_port
                )
                clients.add(writer)

                async def copy(source, destination):
                    try:
                        while data := await source.read(65536):
                            destination.write(data)
                            await destination.drain()
                    except ConnectionError:
                        pass
                    finally:
                        destination.close()

                try:
                    await asyncio.gather(copy(reader, peer), copy(upstream, writer))
                finally:
                    clients.discard(writer)

            async with await asyncio.start_server(proxy, "127.0.0.1", 0) as relay:
                port = relay.sockets[0].getsockname()[1]
                async with gateway(tmp_path, f"https://127.0.0.1:{port}") as link:
                    async with connect(link) as socket:
                        await socket.send(hello())
                        assert json.loads(await socket.recv())["kind"] == "welcome"
                        assert json.loads(await socket.recv())["kind"] == "state"
                        online = False
                        for client in clients:
                            client.close()
                        for percent in (35, 34):
                            await socket.send(
                                json.dumps(
                                    {
                                        "kind": "report",
                                        "record": {
                                            "kind": "battery",
                                            "payload": {"percent": percent},
                                        },
                                    }
                                )
                            )
                        await socket.send(
                            json.dumps(
                                {
                                    "kind": "object",
                                    "record": {
                                        "ref": "offline",
                                        "size": 3,
                                        "name": "test.bin",
                                    },
                                }
                            )
                        )
                        await socket.send(b"123")
                        await offline_request.wait()
                        online = True
                        reply = json.loads(await socket.recv())
                        assert reply["kind"] == "objectStored"
                    tls = ssl.create_default_context(cafile=tmp_path / "cert.pem")
                    async with connect(
                        url.replace("https:", "wss:") + "/events?after=0",
                        ssl=tls,
                        additional_headers={"atlas-protocol-version": VERSION},
                    ) as events:
                        records = []
                        async for data in events:
                            event = json.loads(data)
                            if event.get("kind") == "battery":
                                records.append(event["payload"]["percent"])
                            if (
                                event.get("kind") == "contact"
                                and not event["payload"]["inContact"]
                            ):
                                break
                        else:
                            raise AssertionError("Missing disconnect report")
                        assert records == [35, 34]

    asyncio.run(asyncio.wait_for(scenario(), 30))
