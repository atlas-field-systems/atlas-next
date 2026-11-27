import asyncio
import json
import ssl
from urllib.request import Request, urlopen

from websockets.asyncio.client import connect

from scenario import VERSION, hello, run
from simulated_asset import simulated_asset


def operator(url, directory):
    context = ssl.create_default_context(cafile=directory / "cert.pem")

    def call(path, body=None, method=None):
        request = Request(
            url + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={
                "Atlas-Protocol-Version": VERSION,
                "Content-Type": "application/json",
            },
            method=method,
        )
        with urlopen(request, context=context, timeout=5) as response:
            return json.load(response)

    return call


async def until(read, expected):
    async with asyncio.timeout(5):
        while read() != expected:
            await asyncio.sleep(0.02)


def test_operator_tasks_finish_in_core():
    async def scenario(url, link, directory):
        call = operator(url, directory)
        async with simulated_asset(link) as simulated:
            asset = call("/picture")["assets"][0]["assetId"]
            for command in [
                {"name": "takeoff"},
                {"name": "move-to", "latitude": 0.00001, "longitude": 0.00001},
            ]:
                task = call("/tasks", {"assetId": asset, "command": command})
                await until(
                    lambda task=task: call("/tasks/" + task["taskId"])["task"]["state"],
                    "done",
                )

            assert simulated.position[:2] == (0.00001, 0.00001)

    asyncio.run(run(scenario))


def test_reorder_awaits_matching_asset_queue():
    async def scenario(url, link, directory):
        call = operator(url, directory)
        async with connect(link) as socket:
            frame = json.loads(hello())
            frame["record"]["description"]["commands"] = ["land"]
            await socket.send(json.dumps(frame))
            assert json.loads(await socket.recv())["kind"] == "welcome"
            asset = call("/picture")["assets"][0]["assetId"]
            path = f"/assets/{asset}/queue"
            order = [
                call("/tasks", {"assetId": asset, "command": {"name": "land"}})[
                    "taskId"
                ]
                for _ in range(2)
            ]

            async def receive_and_confirm(wanted):
                async with asyncio.timeout(3):
                    while True:
                        frame = json.loads(await socket.recv())
                        assert frame["kind"] == "state"
                        if frame["record"]["wantedOrder"] == wanted:
                            break
                await socket.send(
                    json.dumps({"kind": "queue", "record": {"queue": wanted}})
                )
                await until(lambda: call(path)["awaitingAsset"], False)
                assert call(path)["queue"] == wanted

            await receive_and_confirm(order)
            reordered = list(reversed(order))
            call(path, {"queue": reordered}, "PUT")
            assert call(path) == {
                "queue": order,
                "wanted": reordered,
                "awaitingAsset": True,
                "stale": False,
            }
            await receive_and_confirm(reordered)

    asyncio.run(run(scenario))


def test_refusal_reaches_core_with_scripted_reason():
    async def scenario(url, link, directory):
        call = operator(url, directory)
        reason = "Scenario refused landing"
        async with simulated_asset(link, refuse={"land": reason}):
            asset = call("/picture")["assets"][0]["assetId"]
            task = call("/tasks", {"assetId": asset, "command": {"name": "land"}})
            path = "/tasks/" + task["taskId"]
            await until(lambda: call(path)["task"]["state"], "failed")
            assert call(path)["task"]["reason"] == reason

    asyncio.run(run(scenario))


def test_paused_asset_confirms_cancel_then_resumes_remaining_work():
    async def scenario(url, link, directory):
        call = operator(url, directory)
        async with simulated_asset(link) as simulated:
            asset = call("/picture")["assets"][0]["assetId"]
            settings = f"/assets/{asset}/settings"

            def paused():
                reports = call("/picture")["assets"][0]["reports"]
                return reports.get("settings", {}).get("pause")

            movement = call(
                "/tasks",
                {
                    "assetId": asset,
                    "command": {"name": "move-to", "latitude": 0.0004, "longitude": 0},
                },
            )
            moving = "/tasks/" + movement["taskId"]
            await until(lambda: call(moving)["task"]["state"], "running")
            call(settings, {"name": "pause", "value": True})
            await until(paused, True)
            held_position = simulated.position
            tasks = [
                call("/tasks", {"assetId": asset, "command": {"name": "takeoff"}})[
                    "taskId"
                ]
                for _ in range(2)
            ]
            await until(lambda: call(f"/assets/{asset}/queue")["queue"], tasks)
            held, cancelled = ["/tasks/" + task for task in tasks]
            call(cancelled + "/cancel", {})
            await until(lambda: call(cancelled)["task"]["state"], "cancelled")
            assert call(held)["task"]["state"] == "queued"
            assert call(moving)["task"]["state"] == "running"
            assert simulated.position == held_position

            call(settings, {"name": "pause", "value": False})
            await until(paused, False)
            await until(lambda: call(held)["task"]["state"], "done")
            assert call(moving)["task"]["state"] == "done"

    asyncio.run(run(scenario))
