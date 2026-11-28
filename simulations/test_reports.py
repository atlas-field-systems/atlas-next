import asyncio
import json

import pytest
from websockets.asyncio.client import connect

from scenario import hello, run


def test_invalid_report_keeps_socket_open_and_valid_report_is_silent():
    async def scenario(url, link, directory):
        async with connect(link) as socket:
            await socket.send(hello())
            assert json.loads(await socket.recv())["kind"] == "welcome"
            assert json.loads(await socket.recv())["kind"] == "state"
            for percent in (101, 50, 101):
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
                if percent == 101:
                    assert json.loads(await asyncio.wait_for(socket.recv(), 2)) == {
                        "kind": "error",
                        "record": {"reasons": ["/percent must be <= 100"]},
                    }

    asyncio.run(run(scenario))


@pytest.mark.scenario("flight")
def test_flight_changes_core_picture():
    from runner import execute, load

    asyncio.run(execute(load("flight"), {}))
