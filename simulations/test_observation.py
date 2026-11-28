import asyncio
import json

import pytest
from websockets.asyncio.client import connect

from runner import execute
from scenario import hello, run
from scenarios.photograph import photograph


@pytest.mark.scenario(photograph.__name__)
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
