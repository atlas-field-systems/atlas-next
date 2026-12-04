import asyncio
import json
import ssl
from urllib.parse import urlsplit

from websockets.asyncio.client import connect

from scenario import VERSION, core, gateway, hello, picture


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
                    async with connect(link) as original, connect(link) as socket:
                        greeting = json.loads(hello())
                        greeting["record"]["description"]["commands"] = [
                            "takeoff",
                            "land",
                        ]
                        greeting["record"]["availableCommands"] = ["takeoff"]
                        await original.send(json.dumps(greeting))
                        assert json.loads(await original.recv())["kind"] == "welcome"
                        cached_state = json.loads(await original.recv())
                        assert cached_state["kind"] == "state"
                        await original.close()
                        while (
                            picture(url, tmp_path)["assets"][0]["inContact"]
                            is not False
                        ):
                            await asyncio.sleep(0.01)
                        online = False
                        for client in clients:
                            client.close()
                        # The returning Asset gets its state before the Core link recovers.
                        greeting["record"]["availableCommands"] = ["land"]
                        await socket.send(json.dumps(greeting))
                        assert json.loads(await socket.recv())["kind"] == "welcome"
                        assert json.loads(await socket.recv()) == cached_state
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
                        await socket.send(
                            json.dumps(
                                {
                                    "kind": "report",
                                    "record": {
                                        "kind": "battery",
                                        "payload": {"percent": "bad"},
                                    },
                                }
                            )
                        )
                        error = json.loads(await asyncio.wait_for(socket.recv(), 2))
                        assert error["kind"] == "error"
                        assert "/percent must be number" in error["record"]["reasons"]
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
                        contacts = []
                        availability = []
                        async for data in events:
                            event = json.loads(data)
                            if event.get("kind") == "battery":
                                records.append(event["payload"]["percent"])
                            if event.get("kind") == "commandAvailability":
                                availability.append(
                                    event["payload"]["availableCommands"]
                                )
                            if event.get("kind") == "contact":
                                contacts.append(event["payload"]["inContact"])
                                if records and not contacts[-1]:
                                    break
                        else:
                            raise AssertionError("Missing disconnect report")
                        assert records == [35, 34]
                        assert contacts[-2:] == [True, False]
                        assert availability == [["land"]]

    asyncio.run(asyncio.wait_for(scenario(), 30))
