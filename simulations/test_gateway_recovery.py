import asyncio
import json
import ssl
from contextlib import AsyncExitStack
from copy import deepcopy
from urllib.parse import urlsplit

import pytest
from websockets.asyncio.client import connect

from operator_client import Operator
from scenario import core, gateway, handshake, hello, point_observation, process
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


def test_failed_registration_receipt_save_leaves_description_open(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            blocked = tmp_path / "gateway.json.state"
            blocked.unlink()
            blocked.mkdir()
            async with connect(link) as socket:
                await socket.send(hello())
                error = json.loads(await socket.recv())
                assert error["kind"] == "error"
                assert "EISDIR" in error["record"]["reasons"][0]
            assert (await operator.picture())["assets"] == []
            blocked.rmdir()
            corrected = json.loads(hello())
            description = corrected["record"]["description"]
            description["commands"] = ["land"]
            async with connect(link) as socket:
                await handshake(socket, json.dumps(corrected))
            (asset,) = (await operator.picture())["assets"]
            assert asset["description"] == description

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
            greeting = json.loads(hello())
            greeting["record"]["description"]["commands"] = ["takeoff", "land"]
            greeting["record"]["availableCommands"] = ["takeoff"]
            async with gateway(tmp_path, url) as link, connect(link) as socket:
                await socket.send(json.dumps(greeting))
                assert json.loads(await socket.recv())["kind"] == "error"
            async with gateway(tmp_path, url) as link:
                async with connect(link) as socket:
                    changed = deepcopy(greeting)
                    changed["record"]["description"]["reports"] = []
                    await socket.send(json.dumps(changed))
                    assert (
                        "Asset description changed"
                        in json.loads(await socket.recv())["record"]["reasons"]
                    )
                async with connect(link) as socket:
                    greeting["record"]["availableCommands"] = ["land"]
                    await socket.send(json.dumps(greeting))
                    assert json.loads(await socket.recv())["kind"] == "welcome"
                    operator = Operator(
                        url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                    )
                    (asset,) = (await operator.picture())["assets"]
                    assert (
                        asset["assetId"] == json.loads(accepted.read_text())["assetId"]
                    )
                    assert asset["availableCommands"] == ["land"]

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_writes_received_during_core_recovery_use_the_fresh_asset_id(
    tmp_path, monkeypatch
):
    hook = tmp_path / "hold-requests.mjs"
    hook.write_text("""
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const send = globalThis.fetch;
async function hold(name, signal) {
  writeFileSync(name + '.held', '');
  while (!existsSync(name + '.release')) await delay(10, undefined, { signal });
}
globalThis.fetch = async (url, init) => {
  const route = new URL(url).pathname;
  if (route === '/registrations' && existsSync('hold-registration')) {
    await hold('registration', init.signal);
  }
  const response = await send(url, init);
  if (route.endsWith('/reports/battery') && JSON.parse(init.body).percent === 17) {
    await hold('old-reply', init.signal);
  }
  return response;
};
""")
    monkeypatch.setenv("NODE_OPTIONS", f"--import={hook.as_uri()}")

    async def wait_until_held(name):
        async with asyncio.timeout(5):
            while not (tmp_path / f"{name}.held").exists():
                await asyncio.sleep(0.01)

    async def scenario():
        async with AsyncExitStack() as clients:
            async with core(tmp_path) as url:
                operator = Operator(
                    url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                )
                link = await clients.enter_async_context(gateway(tmp_path, url))
                socket = await clients.enter_async_context(connect(link))
                greeting = json.loads(hello())
                greeting["record"]["description"]["reports"].append("observation")
                greeting["record"]["description"]["commands"] = ["takeoff", "land"]
                greeting["record"]["availableCommands"] = ["takeoff"]
                await handshake(socket, json.dumps(greeting))
                await socket.send(
                    json.dumps(
                        {
                            "kind": "report",
                            "record": {
                                "kind": "commandAvailability",
                                "payload": {"availableCommands": ["land"]},
                            },
                        }
                    )
                )
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: picture["assets"][0]["availableCommands"],
                    ["land"],
                )
                (asset,) = (await operator.picture())["assets"]
                old_id = asset["assetId"]
                observation = point_observation("Meadow", 42, -73, "camera")
                observation["threadId"] = old_id + ".1"
                observation["observedAt"] = "2026-12-04T00:00:00.000Z"

                async def observe(record):
                    await socket.send(
                        json.dumps({"kind": "observation", "record": record})
                    )

                await observe(observation)
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: [row["payload"] for row in picture["observations"]],
                    [observation],
                )

                async def battery(percent):
                    report = {"kind": "battery", "payload": {"percent": percent}}
                    await socket.send(json.dumps({"kind": "report", "record": report}))

                async def expect_error(reason):
                    async with asyncio.timeout(5):
                        while (frame := json.loads(await socket.recv()))[
                            "kind"
                        ] == "state":
                            pass
                    assert frame == {"kind": "error", "record": {"reasons": [reason]}}

                await battery(17)
                await wait_until_held("old-reply")
                (old,) = (await operator.picture())["assets"]
                assert old["reports"]["battery"] == {"percent": 17}
                await battery(29)
                # The validation error confirms 29 arrived while the reply is held.
                await battery("invalid")
                await expect_error("/percent must be number")
                (tmp_path / "hold-registration").touch()

            await clients.enter_async_context(
                process("simulations/open-core.mjs", tmp_path, str(urlsplit(url).port))
            )
            await wait_until_held("registration")
            assert (await operator.picture())["assets"] == []
            (tmp_path / "old-reply.release").touch()
            await expect_error("Core run changed")
            await expect_error("Core run changed")

            queued = {**observation, "observedAt": "2026-12-05T00:00:00.000Z"}
            await battery(81)
            await observe(queued)
            await battery("invalid")
            await expect_error("/percent must be number")
            (tmp_path / "registration.release").touch()
            await expect_value(
                operator,
                "/picture",
                lambda picture: [a["inContact"] for a in picture["assets"]],
                [True],
            )
            (fresh,) = (await operator.picture())["assets"]
            asset_id = fresh["assetId"]
            assert asset_id != old_id
            async with asyncio.timeout(5):
                while (frame := json.loads(await socket.recv()))["kind"] == "state":
                    pass
            assert frame == {"kind": "welcome", "record": {"assetId": asset_id}}
            continued = {**observation, "observedAt": "2026-12-06T00:00:00.000Z"}
            await observe(continued)
            await battery(65)

            reports = []

            def through_final_battery(event):
                if event.get("kind") in ("battery", "observation"):
                    reports.append((event["assetId"], event["kind"], event["payload"]))
                return event.get("kind") == "battery" and event["payload"] == {
                    "percent": 65
                }

            async with operator.events(after="0") as events:
                await operator.next_event(
                    "final battery report in the new Run", events, through_final_battery
                )
            assert fresh["availableCommands"] == ["land"]
            assert reports == [
                (asset_id, "battery", {"percent": 81}),
                (asset_id, "observation", queued),
                (asset_id, "observation", continued),
                (asset_id, "battery", {"percent": 65}),
            ]

    asyncio.run(asyncio.wait_for(scenario(), 30))


@pytest.mark.parametrize(
    "stale_frame",
    [
        {
            "kind": "taskState",
            "record": {
                "taskId": "T999",
                "state": "done",
            },
        },
        {"kind": "report", "record": {"kind": "battery", "payload": {"percent": 81}}},
    ],
    ids=["task-lookup", "report-write"],
)
def test_http_detects_fresh_core_while_event_socket_is_offline(
    tmp_path, monkeypatch, stale_frame
):

    destination = tmp_path / "http-port"
    hook = tmp_path / "route-http.mjs"
    hook.write_text("""
import { existsSync, readFileSync } from 'node:fs';
const send = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(input);
  if (existsSync(process.env.HTTP_PORT)) url.port = readFileSync(process.env.HTTP_PORT, 'utf8');
  return send(url, options);
};
""")
    monkeypatch.setenv("NODE_OPTIONS", f"--import={hook.as_uri()}")
    monkeypatch.setenv("HTTP_PORT", str(destination))

    async def scenario():
        async with AsyncExitStack() as clients:
            async with core(tmp_path) as url:
                link = await clients.enter_async_context(gateway(tmp_path, url))
                socket = await clients.enter_async_context(connect(link))
                await socket.send(hello())
                assert json.loads(await socket.recv()) == {
                    "kind": "welcome",
                    "record": {"assetId": "A1"},
                }
                assert json.loads(await socket.recv())["kind"] == "state"
            # The event socket keeps reconnecting to the closed port.
            async with process("simulations/open-core.mjs", tmp_path) as port:
                destination.write_text(str(port))
                await socket.send(json.dumps(stale_frame))
                assert json.loads(await socket.recv()) == {
                    "kind": "welcome",
                    "record": {"assetId": "A2"},
                }
                while (frame := json.loads(await socket.recv()))["kind"] == "state":
                    pass
                assert frame["record"]["reasons"] == ["Core run changed"]
                operator = Operator(
                    f"https://127.0.0.1:{port}",
                    ssl.create_default_context(cafile=tmp_path / "cert.pem"),
                )
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: [a["inContact"] for a in picture["assets"]],
                    [True],
                )

                (asset,) = (await operator.picture())["assets"]
                assert "battery" not in asset["reports"]
                await socket.send(
                    json.dumps(
                        {
                            "kind": "report",
                            "record": {"kind": "battery", "payload": {"percent": 65}},
                        }
                    )
                )
                if stale_frame["kind"] == "report":
                    async with operator.events(after="0") as events:
                        while True:
                            event = json.loads(await events.recv())
                            if (
                                event.get("assetId") != asset["assetId"]
                                or event.get("kind") != "battery"
                            ):
                                continue
                            assert event["payload"] != stale_frame["record"]["payload"]
                            if event["payload"] == {"percent": 65}:
                                break
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: picture["assets"][0]["reports"].get("battery"),
                    {"percent": 65},
                )

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_gateway_resumes_task_delivery_after_silent_disconnect(tmp_path):
    async def scenario():
        async with core(tmp_path) as url:
            tls = ssl.create_default_context(cafile=tmp_path / "cert.pem")
            operator = Operator(url, tls)
            relay_tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            relay_tls.load_cert_chain(tmp_path / "cert.pem", tmp_path / "key.pem")
            event_links = []
            allow_reconnect = asyncio.Event()
            reconnected = asyncio.Event()
            silenced = set()

            async def proxy(reader, writer):
                upstream, peer = await asyncio.open_connection(
                    "127.0.0.1", urlsplit(url).port, ssl=tls
                )

                async def copy(source, destination):
                    while data := await source.read(65536):
                        if writer not in silenced:
                            destination.write(data)
                            await destination.drain()

                try:
                    request = await reader.readuntil(b"\r\n\r\n")
                    if request.startswith(b"GET /events?stream=picture "):
                        event_links.append(writer)
                        if len(event_links) == 2:
                            await allow_reconnect.wait()
                            reconnected.set()
                    peer.write(request)
                    await peer.drain()
                    async with asyncio.TaskGroup() as group:
                        first = group.create_task(copy(reader, peer))
                        second = group.create_task(copy(upstream, writer))
                        await asyncio.wait(
                            (first, second), return_when=asyncio.FIRST_COMPLETED
                        )
                        first.cancel()
                        second.cancel()
                except* ConnectionError, asyncio.IncompleteReadError:
                    pass
                finally:
                    writer.close()
                    peer.close()

            async with await asyncio.start_server(
                proxy, "127.0.0.1", 0, ssl=relay_tls
            ) as relay:
                port = relay.sockets[0].getsockname()[1]
                async with (
                    gateway(tmp_path, f"https://127.0.0.1:{port}") as link,
                    connect(link) as socket,
                ):
                    greeting = json.loads(hello())
                    greeting["record"]["description"]["commands"] = ["land"]
                    greeting["record"]["availableCommands"] = ["land"]
                    await handshake(socket, json.dumps(greeting))
                    (asset,) = (await operator.picture())["assets"]

                    async def receive_task(task_id):
                        while True:
                            frame = json.loads(await socket.recv())
                            if (
                                frame["kind"] == "state"
                                and task_id in frame["record"]["wantedOrder"]
                            ):
                                return

                    before = await operator.send_task(
                        asset["assetId"], {"name": "land"}
                    )
                    assert isinstance(before, dict)
                    await receive_task(before["taskId"])
                    assert len(event_links) == 1
                    # Stall only the event socket. HTTP reads remain healthy.
                    silenced.add(event_links[0])
                    after = await operator.send_task(asset["assetId"], {"name": "land"})
                    assert isinstance(after, dict)
                    assert not reconnected.is_set()
                    allow_reconnect.set()
                    await reconnected.wait()
                    await receive_task(after["taskId"])

    asyncio.run(asyncio.wait_for(scenario(), 25))
