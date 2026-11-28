import asyncio
import json

import pytest
from websockets.asyncio.client import connect

from runner import execute
from scenario import handshake, hello, picture, run
from scenarios.flight import flight, report


def test_invalid_report_keeps_socket_open_and_valid_report_is_silent():
    async def scenario(url, link, directory):
        async with connect(link) as socket:
            greeting = json.loads(hello())
            greeting["record"]["description"]["reports"] = ["battery"]
            await handshake(socket, json.dumps(greeting))

            await report(socket, "battery", {"percent": 101})
            assert json.loads(await asyncio.wait_for(socket.recv(), 2)) == {
                "kind": "error",
                "record": {"reasons": ["/percent must be <= 100"]},
            }
            await report(socket, "battery", {"percent": 50})
            # Core rejects the undeclared report after processing the queued battery.
            await report(
                socket,
                "position",
                {"latitude": 0, "longitude": 0, "altitude": 0, "heading": 0},
            )
            assert json.loads(await asyncio.wait_for(socket.recv(), 2)) == {
                "kind": "error",
                "record": {"reasons": ["Unsupported report kind"]},
            }
            (asset,) = (await asyncio.to_thread(picture, url, directory))["assets"]
            assert asset["reports"].get("battery") == {"percent": 50}

    asyncio.run(run(scenario))


@pytest.mark.scenario(flight.__name__)
def test_flight_changes_core_picture():
    asyncio.run(execute(flight, {}))
