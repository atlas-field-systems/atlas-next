import asyncio
import json
from contextlib import asynccontextmanager
from dataclasses import replace
from urllib.parse import urlsplit

import pytest
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

from operator_client import FailedExpectation
from runner import execute
from scenario import hello, run
from scenarios._tasks import expect_value, registered_asset
from scenarios.photograph import photograph


@pytest.mark.scenario(photograph.__name__)
def test_quadcopter_photographs_meadow():
    asyncio.run(execute(photograph, {}))


def test_photograph_fails_and_cleans_up_when_gateway_receipt_is_withheld():
    async def exercise():
        receipts = []
        service_ports = []
        relay_link = ""

        @asynccontextmanager
        async def relay_gateway(operator, link):
            nonlocal relay_link
            service_ports.extend((urlsplit(operator.url).port, urlsplit(link).port))

            async def relay(client):
                async with connect(link) as upstream, asyncio.TaskGroup() as group:

                    async def receive():
                        async for message in upstream:
                            frame = json.loads(message)
                            if frame["kind"] == "objectStored":
                                receipts.append(frame["record"])
                            else:
                                await client.send(message)

                    incoming = group.create_task(receive())
                    try:
                        async for message in client:
                            await upstream.send(message)
                    finally:
                        incoming.cancel()

            try:
                async with serve(relay, "127.0.0.1", 0) as server:
                    relay_link = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}"
                    yield
            finally:
                picture = await operator.picture()
                assert not picture["observations"]
                assert len(receipts) == 1
                assert [
                    (obj["objectId"], obj["name"]) for obj in picture["objects"]
                ] == [(receipts[0]["objectId"], "meadow.pgm")]

        async def scenario(run):
            await photograph(replace(run, gateway=relay_link))

        async with asyncio.timeout(12):
            with pytest.raises(
                FailedExpectation, match="Gateway acknowledges the photograph upload"
            ):
                await execute(scenario, {}, observe=relay_gateway)
            for port in service_ports:
                with pytest.raises(ConnectionRefusedError):
                    await asyncio.open_connection("127.0.0.1", port)

    asyncio.run(exercise())


def test_ip_gateway_preserves_all_five_measurements():
    observer = {
        "latitude": {"value": 42, "error": 0.001},
        "longitude": {"value": -73, "error": 0.002},
        "altitude": {"value": 50, "error": 1},
    }
    bearing = {"observer": observer, "azimuth": {"value": 12, "error": 2}}
    distance = {"value": 20, "error": 3}
    measurements = [
        {
            "type": "point",
            "latitude": 42,
            "longitude": -73,
            "horizontalError": {
                "type": "ellipse",
                "semiMajor": 5,
                "semiMinor": 2,
                "orientation": 30,
            },
        },
        {"type": "bearing", **bearing, "elevation": {"value": -3, "error": 1}},
        {"type": "bearing-range", **bearing, "range": distance},
        {"type": "range", "observer": observer, "range": distance},
        {
            "type": "area",
            "corners": [
                {"latitude": 42, "longitude": -73},
                {"latitude": 42, "longitude": -72},
                {"latitude": 41, "longitude": -73},
            ],
            "altitudeBand": {"bottom": 10, "top": 20},
        },
    ]
    records = [
        {
            "observedAt": "2026-11-29T12:00:00.123Z",
            "detectedKind": "unknown",
            "sensor": "other",
            "threadId": measurement["type"],
            "confidence": 0.75,
            "measurement": measurement,
        }
        for measurement in measurements
    ]

    async def scenario(run):
        async with registered_asset(run, "sensor") as (asset_id, client):
            for record in records:
                await client.observe(record)
            await expect_value(
                run.operator,
                "/picture",
                lambda p: {
                    observation["payload"]["threadId"]: observation["payload"]
                    for observation in p["observations"]
                    if observation["assetId"] == asset_id
                },
                {record["threadId"]: record for record in records},
                name="Core preserves every Observation sent over the IP Fieldlink",
            )

    asyncio.run(execute(scenario, {}))


def test_invalid_observation_returns_each_reason():
    async def invalid(url, link, directory):
        async with connect(link) as socket:
            await socket.send(hello())
            await socket.recv()
            await socket.recv()
            await socket.send(json.dumps({"kind": "observation", "record": {}}))
            error = json.loads(await socket.recv())
            assert error["kind"] == "error"
            assert set(error["record"]["reasons"]) == {
                f"must have required property '{field}'"
                for field in ("observedAt", "detectedKind", "sensor", "measurement")
            }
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


def test_gateway_retries_committed_object_and_observation(tmp_path, monkeypatch):
    # Drop each route's first accepted reply at the gateway's fetch boundary.
    hook = tmp_path / "drop-reply.mjs"
    log = tmp_path / "accepted.jsonl"
    hook.write_text("""
import { appendFileSync } from 'node:fs';
const send = globalThis.fetch;
const dropped = new Set();
globalThis.fetch = async (url, init) => {
  const response = await send(url, init);
  const path = new URL(url).pathname;
  if (init?.method === 'POST' && response.ok &&
      (path === '/objects' || path.endsWith('/reports/observation'))) {
    const body = await response.clone().json();
    appendFileSync(process.env.ACCEPTED_LOG, JSON.stringify({ path, body }) + '\\n');
    if (!dropped.has(path)) {
      dropped.add(path);
      await response.body.cancel();
      throw new TypeError('connection lost', { cause: new Error('lost reply') });
    }
  }
  return response;
};
""")
    monkeypatch.setenv("NODE_OPTIONS", f"--import={hook.as_uri()}")
    monkeypatch.setenv("ACCEPTED_LOG", str(log))
    asyncio.run(execute(photograph, {}))
    replies = [json.loads(line) for line in log.read_text().splitlines()]
    objects = [r["body"]["objectId"] for r in replies if r["path"] == "/objects"]
    observations = [
        r["body"]["observationId"]
        for r in replies
        if r["path"].endswith("/observation")
    ]
    assert len(objects) == 2 and objects[0] == objects[1]
    assert len(observations) == 3 and observations[0] == observations[1]
    assert observations[2] != observations[1]
