import asyncio
import json

from websockets.asyncio.client import connect

from runner import execute
from scenario import hello, run
from scenarios.photograph import photograph


def test_quadcopter_photographs_meadow():
    asyncio.run(execute(photograph, {}))


def test_invalid_observation_returns_each_reason():
    async def invalid(url, link, directory):
        async with connect(link) as socket:
            await socket.send(hello())
            await socket.recv()
            await socket.recv()
            await socket.send(json.dumps({"kind": "observation", "record": {}}))
            error = json.loads(await socket.recv())
            assert error["kind"] == "error"
            assert len(error["record"]["reasons"]) == 3
            await socket.send(
                json.dumps(
                    {
                        "kind": "object",
                        "record": {"name": "empty.txt", "size": 0, "ref": "retry"},
                    }
                )
            )
            await socket.send(b"")
            stored = json.loads(await socket.recv())
            assert stored["kind"] == "objectStored"
            assert stored["record"]["ref"] == "retry"

    asyncio.run(run(invalid))
