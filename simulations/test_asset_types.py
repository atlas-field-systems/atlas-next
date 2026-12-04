import asyncio
import json
from uuid import uuid4

import pytest
from websockets.asyncio.client import connect

from operator_client import FailedExpectation
from runner import execute
from scenario import handshake, hello
from scenarios._tasks import (
    expect_state,
    expect_value,
    ids,
    registered_asset,
    socket_asset_id,
    task,
)
from scenarios.asset_types import asset_types
from scenarios.command_overrides import command_overrides
from scenarios.fixed_wing import fixed_wing


@pytest.mark.scenario(asset_types.__name__)
def test_asset_types():
    asyncio.run(execute(asset_types, {}))


@pytest.mark.scenario(fixed_wing.__name__)
def test_fixed_wing():
    asyncio.run(execute(fixed_wing, {}))


@pytest.mark.scenario(command_overrides.__name__)
def test_command_overrides():
    asyncio.run(execute(command_overrides, {}))


def test_aircraft_reports_queue_availability_and_resends_it_on_reconnect():
    async def scenario(run):
        operator = run.operator
        async with registered_asset(run, "quadcopter") as (asset_id, client):
            path = f"/assets/{asset_id}"
            assert (await operator.request(path))["availableCommands"] == ["takeoff"]
            await operator.request(path + "/settings", {"name": "pause", "value": True})
            await expect_value(
                operator,
                path,
                lambda asset: asset["reports"].get("settings"),
                {"pause": True},
            )
            takeoff = await task(operator, asset_id, {"name": "takeoff"})
            await expect_state(operator, takeoff, "queued")
            airborne = ["move-to", "return-home", "land"]
            assert (await operator.request(path))["availableCommands"] == airborne
            move = await task(
                operator, asset_id, {"name": "move-to", "latitude": 1, "longitude": 2}
            )
            await expect_state(operator, move, "queued")
            await client.disconnect()
            await expect_value(operator, path, lambda asset: asset["inContact"], False)
            await client.reconnect()
            await expect_value(operator, path, lambda asset: asset["inContact"], True)

            reports = []
            contacts = []

            def through_reconnect(event):
                if event.get("assetId") != asset_id:
                    return False
                if event.get("kind") == "commandAvailability":
                    reports.append(event["payload"]["availableCommands"])
                if event.get("kind") == "contact":
                    contacts.append(event["payload"]["inContact"])
                return contacts[-2:] == [False, True]

            async with operator.events(after="0") as events:
                await operator.next_event(
                    "Asset reconnect in the log", events, through_reconnect
                )
            assert reports == [airborne, airborne]

    asyncio.run(execute(scenario, {}))


def test_aircraft_keeps_queue_availability_as_takeoff_and_land_start():
    async def scenario(run):
        operator = run.operator
        async with registered_asset(run, "quadcopter") as (asset_id, _):
            takeoff = await task(operator, asset_id, {"name": "takeoff"})
            await expect_state(operator, takeoff, "done")
            land = await task(operator, asset_id, {"name": "land"})

            reports = []

            def through_landing(event):
                if event.get("assetId") != asset_id:
                    return False
                if event.get("kind") == "commandAvailability":
                    reports.append(event["payload"]["availableCommands"])
                return (
                    event.get("type") == "task"
                    and event.get("taskId") == land.removeprefix("/tasks/")
                    and event.get("state") == "done"
                )

            async with operator.events(after="0") as events:
                await operator.next_event("landing completed", events, through_landing)
            assert reports == [["move-to", "return-home", "land"], ["takeoff"]]

    asyncio.run(execute(scenario, {}))


def test_concurrent_registrations_identify_each_socket():
    async def scenario(run):
        before = await ids(run.operator)
        async with connect(run.gateway) as first, connect(run.gateway) as second:
            for socket, kind in [(first, "sensor"), (second, "rover")]:
                greeting = json.loads(hello())
                greeting["record"]["linkIdentity"] = str(uuid4())
                greeting["record"]["description"]["type"] = kind
                await socket.send(json.dumps(greeting))
                assert json.loads(await socket.recv())["kind"] == "welcome"
            first_id, second_id = await asyncio.gather(
                socket_asset_id(run.operator, before, first),
                socket_asset_id(run.operator, before, second),
            )
            picture = await run.operator.picture()
            types = {a["assetId"]: a["description"]["type"] for a in picture["assets"]}
            assert (types[first_id], types[second_id]) == ("sensor", "rover")

    asyncio.run(execute(scenario, {}))


def test_single_unrelated_registration_is_not_attributed_to_socket():
    async def scenario(run):
        async with connect(run.gateway) as existing, connect(run.gateway) as other:
            await handshake(existing, hello(identity="existing"))
            before = await ids(run.operator)
            await handshake(other, hello(identity="other"))
            assert len((await ids(run.operator)) - before) == 1
            with pytest.raises(
                FailedExpectation,
                match="Core did not identify the newly registered Asset",
            ):
                await socket_asset_id(run.operator, before, existing)

    asyncio.run(execute(scenario, {}))


@pytest.mark.parametrize("task_count", [0, 12_000])
def test_matching_pause_in_first_state_of_fresh_run(task_count):
    from websockets.asyncio.server import serve

    from simulated_asset import simulated_asset

    async def run():
        connection = asyncio.get_running_loop().create_future()
        pause = {"name": "pause", "value": True}
        tasks = [
            {
                "task": {
                    "taskId": f"T{number}",
                    "command": {"name": "return-home"},
                    "state": "done",
                },
                "requests": {},
            }
            for number in range(1, task_count + 1)
        ]
        state = {"settings": [pause], "tasks": tasks, "wantedOrder": []}
        message = json.dumps({"kind": "state", "record": state})
        if task_count:
            assert len(message.encode()) > 2**20

        async def peer(socket):
            await socket.recv()  # hello
            await socket.send(
                json.dumps({"kind": "welcome", "record": {"assetId": "A1"}})
            )
            connection.set_result(socket)
            await socket.wait_closed()

        async with serve(peer, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            async with simulated_asset(f"ws://127.0.0.1:{port}", asset_type="rover"):
                socket = await connection
                for _ in range(2):
                    await socket.send(message)
                    while True:
                        frame = json.loads(await socket.recv())
                        if frame["record"].get("kind") == "setting":
                            assert frame["record"]["payload"] == pause
                            break

    asyncio.run(asyncio.wait_for(run(), 5))
