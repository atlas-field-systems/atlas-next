import asyncio
import json
import os
import ssl

from websockets.asyncio.client import connect

from operator_client import Operator
from scenario import ROOT, core, hello


def test_gateway_shows_live_fieldlink_and_asset(tmp_path):
    async def scenario():
        async with core(tmp_path) as url:
            file = tmp_path / "gateway.json"
            file.write_text(
                json.dumps(
                    {
                        "coreUrl": url,
                        "apiKey": "",
                        "ip": {"host": "127.0.0.1", "port": 0, "secret": ""},
                    }
                )
            )
            child = await asyncio.create_subprocess_exec(
                "node",
                ROOT / "gateway/cli.ts",
                str(file),
                env={**os.environ, "NODE_EXTRA_CA_CERTS": str(tmp_path / "cert.pem")},
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
            )
            try:
                assert child.stdout and child.stdin
                await child.stdout.readuntil(b"IP: listening on 127.0.0.1:")
                port = int(await child.stdout.readline())
                async with connect(f"ws://127.0.0.1:{port}") as socket:
                    frame = json.loads(hello())
                    frame["record"]["description"]["commands"] = ["land"]
                    frame["record"]["availableCommands"] = ["land"]
                    await socket.send(json.dumps(frame))
                    assert json.loads(await socket.recv())["kind"] == "welcome"
                    assert json.loads(await socket.recv())["kind"] == "state"
                    file.write_text("{")
                    child.stdin.write(b"3\n")
                    await child.stdout.readuntil(b"Cannot read saved settings")
                    child.stdin.write(b"1\n")
                    await child.stdout.readuntil(f"in contact {url}".encode())
                    await child.stdout.readuntil(
                        f"IP: listening on 127.0.0.1:{port}".encode()
                    )
                    await socket.send(
                        json.dumps(
                            {
                                "kind": "report",
                                "record": {
                                    "kind": "battery",
                                    "payload": {"percent": 71},
                                },
                            }
                        )
                    )
                    operator = Operator(
                        url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                    )
                    await operator.expect(
                        "connected Asset can still report",
                        lambda p: (
                            p["assets"][0]["reports"].get("battery") == {"percent": 71}
                        ),
                        timeout=5,
                    )
                    child.stdin.write(b"2\n")
                    await child.stdout.readuntil(
                        b"quad-1 | IP | quadcopter | in contact"
                    )
                    await child.stdout.readuntil(b"Tasks (last known): none")
                await child.stdout.readuntil(
                    b"quad-1 | IP | quadcopter | out of contact"
                )
                asset = (await operator.picture())["assets"][0]["assetId"]
                task = await operator.send_task(asset, {"name": "land"})
                assert isinstance(task, dict)
                await child.stdout.readuntil(
                    f"{task['taskId']} | land | pending".encode()
                )
                child.stdin.write(b"4\n")
                await child.stdout.readuntil(b"quad-1 out of contact")
                child.stdin.write(b"q\n")
                assert await child.wait() == 0
            finally:
                if child.returncode is None:
                    child.kill()
                    await child.wait()

    asyncio.run(asyncio.wait_for(scenario(), 20))
