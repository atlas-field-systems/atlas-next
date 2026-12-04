import asyncio
import json
import ssl

import pytest
from websockets.asyncio.client import connect

from operator_client import Operator
from runner import execute
from scenario import VERSION, core, gateway, handshake, hello
from scenarios._tasks import expect_value
from scenarios.contact import contact
from scenarios.reconnect import reconnect


@pytest.mark.scenario(contact.__name__)
def test_quiet_socket_and_return():
    run = execute(contact, {"timeout": 4}, gateway_tolerance_ms=300)
    asyncio.run(asyncio.wait_for(run, 30))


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
                await second.send(
                    json.dumps(
                        {
                            "kind": "report",
                            "record": {"kind": "battery", "payload": {"percent": 47}},
                        }
                    )
                )
                async with connect(
                    url.replace("https:", "wss:") + "/events?after=0",
                    ssl=operator.tls,
                    additional_headers={"atlas-protocol-version": VERSION},
                ) as events:
                    contacts = []
                    async for message in events:
                        event = json.loads(message)
                        if event.get("kind") == "contact":
                            contacts.append(event["payload"]["inContact"])
                        if event.get("kind") == "battery":
                            assert event["payload"]["percent"] == 47
                            break
                    else:
                        raise AssertionError(
                            "Event stream ended before replacement report"
                        )
                    assert contacts == [True]
            await expect_value(
                operator,
                "/picture",
                lambda p: [a["inContact"] for a in p["assets"]],
                [False],
            )

    asyncio.run(asyncio.wait_for(scenario(), 30))


@pytest.mark.scenario(reconnect.__name__)
def test_offline_progress_and_reconnect():
    asyncio.run(asyncio.wait_for(execute(reconnect, {}), 30))


def test_return_sends_saved_task_after_welcome(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            greeting = json.loads(hello())
            greeting["record"]["description"]["commands"] = ["land"]
            greeting["record"]["availableCommands"] = ["land"]
            async with connect(link) as first:
                await handshake(first, json.dumps(greeting))
                (asset,) = (await operator.picture())["assets"]
                task = await operator.send_task(asset["assetId"], {"name": "land"})
                assert isinstance(task, dict)
                delivered = json.loads(await first.recv())
                assert delivered["kind"] == "state"
                assert delivered["record"]["wantedOrder"] == [task["taskId"]]
            async with connect(link) as second:
                await second.send(json.dumps(greeting))
                assert json.loads(await second.recv())["kind"] == "welcome"
                assert json.loads(await second.recv()) == {
                    "kind": "state",
                    "record": {
                        "wantedOrder": [task["taskId"]],
                        "tasks": [
                            {
                                "task": {
                                    "taskId": task["taskId"],
                                    "command": {"name": "land"},
                                    "state": "pending",
                                },
                                "requests": {},
                            }
                        ],
                        "settings": [],
                    },
                }

    asyncio.run(asyncio.wait_for(scenario(), 30))


def test_contact_expires_within_one_tolerance_after_last_pong(tmp_path):
    async def scenario():
        async with (
            core(tmp_path) as url,
            gateway(tmp_path, url, toleranceMs=1500) as link,
            connect(link) as socket,
        ):
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            await socket.send(hello())
            assert json.loads(await socket.recv())["kind"] == "welcome"
            await expect_value(
                operator,
                "/picture",
                lambda p: [a["inContact"] for a in p["assets"]],
                [True],
            )
            socket.transport.pause_reading()
            try:
                # Allow 2.2 s to observe the shared picture change after pausing reads.
                # The Fieldlink tolerance is 1.5 s. The margin covers subscribing and receiving the update.
                await expect_value(
                    operator,
                    "/picture",
                    lambda p: [a["inContact"] for a in p["assets"]],
                    [False],
                    timeout=2.2,
                )
            finally:
                socket.transport.resume_reading()

    asyncio.run(asyncio.wait_for(scenario(), 30))
