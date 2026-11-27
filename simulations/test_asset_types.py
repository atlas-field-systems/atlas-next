import asyncio
import json
from uuid import uuid4

from websockets.asyncio.client import connect

from runner import execute, load
from scenario import hello
from scenarios._tasks import ids, socket_asset_id


def test_asset_types():
    asyncio.run(execute(load("asset_types"), {}))


def test_fixed_wing():
    asyncio.run(execute(load("fixed_wing"), {}))


def test_command_overrides():
    asyncio.run(execute(load("command_overrides"), {}))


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


def test_matching_pause_in_first_state_of_fresh_run():
    from websockets.asyncio.server import serve

    from simulated_asset import simulated_asset

    async def run():
        connection = asyncio.get_running_loop().create_future()
        pause = {"name": "pause", "value": True}
        state = {"settings": [pause], "tasks": [], "wantedOrder": []}

        async def peer(socket):
            await socket.recv()  # hello
            await socket.send(json.dumps({"kind": "welcome"}))
            connection.set_result(socket)
            await socket.wait_closed()

        async with serve(peer, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            async with simulated_asset(f"ws://127.0.0.1:{port}", asset_type="rover"):
                socket = await connection
                for _ in range(2):
                    await socket.send(json.dumps({"kind": "state", "record": state}))
                    while True:
                        frame = json.loads(await socket.recv())
                        if frame["record"].get("kind") == "setting":
                            assert frame["record"]["payload"] == pause
                            break

    asyncio.run(asyncio.wait_for(run(), 5))
