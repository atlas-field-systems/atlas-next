import asyncio
import json
import re
import ssl

import pytest
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from picture_replica import UnreadablePicture, apply_picture
from runner import execute
from scenario import ROOT, connect_asset, core, gateway, handshake, hello
from scenarios.flight import report

ANSWERS = ROOT / "shared/testing/picture-stream.json"


def test_picture_matches_cores_recorded_answers_and_rejects_unreadable_data():
    answers = json.loads(ANSWERS.read_text())
    picture = None
    expected = None
    for entry in answers:
        expected = entry.get("picture", expected)
        if entry.get("unreadable"):
            part = re.escape(entry["unreadable"][0])
            with pytest.raises(UnreadablePicture, match=rf" at {part}[.:]"):
                apply_picture(picture, entry["message"])
        else:
            picture = apply_picture(picture, entry["message"])
        assert picture == expected


@pytest.mark.parametrize(
    ("corrupted_percent", "pattern"),
    [("unreadable", r"assets/A1.*reports\.battery"), (float("nan"), "Invalid JSON")],
    ids=["unreadable-battery", "invalid-json"],
)
def test_unreadable_picture_fails_a_running_scenario_without_waiting_for_an_expectation(
    tmp_path, corrupted_percent, pattern
):
    async def run():
        async def scenario(run):
            async with run.operator.picture_updates() as next_picture:
                assert (await next_picture())["assets"] == []
            async with connect_asset(run.gateway) as asset:
                await handshake(asset, hello())
                await report(asset, "battery", {"percent": 50})
                await asyncio.Future()

        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            tls = ssl.create_default_context(cafile=tmp_path / "cert.pem")

            async def picture_stream(client):
                request = client.request
                assert request is not None
                headers = {
                    name: request.headers[name]
                    for name in (
                        "Atlas-Protocol-Version",
                        "Authorization",
                        "X-Atlas-Session",
                    )
                    if name in request.headers
                }
                async with (
                    connect(
                        url.replace("https:", "wss:", 1) + request.path,
                        ssl=tls,
                        additional_headers=headers,
                        max_size=None,
                    ) as upstream,
                    asyncio.TaskGroup() as group,
                ):

                    async def close_upstream_with_client():
                        await client.wait_closed()
                        await upstream.close()

                    group.create_task(close_upstream_with_client())
                    try:
                        async for message in upstream:
                            frame = json.loads(message)
                            for asset in frame.get("changed", {}).get("assets", []):
                                battery = asset["reports"].get("battery")
                                if battery is not None:
                                    battery["percent"] = corrupted_percent
                                    message = json.dumps(frame)
                            await client.send(message)
                    except ConnectionClosed:
                        pass
                    finally:
                        await client.close()

            async with serve(picture_stream, "127.0.0.1", 0) as proxy:
                endpoint = f"http://127.0.0.1:{proxy.sockets[0].getsockname()[1]}"
                with pytest.raises(UnreadablePicture, match=pattern):
                    await asyncio.wait_for(execute(scenario, {}, endpoint, link), 2)

    asyncio.run(run())
