import asyncio
import json
import re

import pytest
from websockets.asyncio.server import serve

from picture_replica import UnreadablePicture, apply_picture
from runner import execute
from scenario import ROOT

ANSWERS = ROOT / "shared/testing/picture-stream.json"


def test_picture_matches_cores_recorded_answers_and_rejects_unreadable_data():
    answers = json.loads(ANSWERS.read_text())
    picture = None
    expected = None
    for entry in answers:
        expected = entry.get("picture", expected)
        if entry.get("unreadable"):
            part = re.escape(entry["unreadable"][0])
            with pytest.raises(UnreadablePicture, match=rf"assets/A1.*{part}"):
                apply_picture(picture, entry["message"])
        else:
            picture = apply_picture(picture, entry["message"])
        assert picture == expected


@pytest.mark.parametrize(
    ("pattern", "use_recorded_corruption"),
    [(r"assets/A1.*reports\.battery", True), ("Invalid JSON", False)],
)
def test_unreadable_picture_fails_a_running_scenario_without_waiting_for_an_expectation(
    pattern, use_recorded_corruption
):
    async def run():
        answers = json.loads(ANSWERS.read_text())
        started = asyncio.Event()

        async def scenario(_run):
            started.set()
            await asyncio.Future()

        async def picture_stream(socket):
            await socket.send(json.dumps(answers[0]["message"]))
            await started.wait()
            message = next(
                entry["message"]
                for entry in answers
                if entry.get("unreadable") == ["reports.battery"]
            )
            if not use_recorded_corruption:
                message["changed"]["assets"][0]["reports"]["battery"]["percent"] = (
                    float("nan")
                )
            await socket.send(json.dumps(message))
            await socket.wait_closed()

        async with serve(picture_stream, "127.0.0.1", 0) as core:
            endpoint = f"http://127.0.0.1:{core.sockets[0].getsockname()[1]}"
            with pytest.raises(UnreadablePicture, match=pattern):
                await asyncio.wait_for(execute(scenario, {}, endpoint, endpoint), 2)

    asyncio.run(run())
