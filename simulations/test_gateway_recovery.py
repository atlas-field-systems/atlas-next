import asyncio
import json
import re
import socket
import ssl
import subprocess
from contextlib import AsyncExitStack

import pytest
from websockets.asyncio.client import connect

from operator_client import Operator
from scenario import ROOT, core, gateway, hello
from scenarios._tasks import expect_value


def test_restarted_gateway_clears_contact_before_assets_return(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, AsyncExitStack() as clients:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            async with gateway(tmp_path, url) as link:
                socket = await clients.enter_async_context(connect(link))
                await socket.send(hello())
                assert json.loads(await socket.recv())["kind"] == "welcome"
                await expect_value(
                    operator,
                    "/picture",
                    lambda picture: [a["inContact"] for a in picture["assets"]],
                    [True],
                )
                (original,) = (await operator.picture())["assets"]
            async with gateway(tmp_path, url):
                (restored,) = (await operator.picture())["assets"]
                assert restored["assetId"] == original["assetId"]
                assert restored["inContact"] is False

    asyncio.run(asyncio.wait_for(scenario(), 30))


@pytest.mark.parametrize("flags", [[], ["--headless"]], ids=["interactive", "headless"])
def test_damaged_state_stops_gateway_startup(tmp_path, flags):
    settings = tmp_path / "gateway.json"
    state = tmp_path / "gateway.json.state"
    state.write_text("{")
    with socket.create_server(("127.0.0.1", 0)) as listener:
        host, port = listener.getsockname()
        settings.write_text(
            json.dumps(
                {
                    "coreUrl": f"https://{host}:{port}",
                    "apiKey": "",
                    "ip": {"host": host, "port": 0, "secret": ""},
                }
            )
        )
        result = subprocess.run(
            ["node", ROOT / "gateway/cli.ts", settings, *flags],
            input="",
            check=False,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode > 0
        assert str(state) in result.stderr
        assert "Malformed JSON" in result.stderr
        assert re.search(
            r"keep the file.*recover.*current Run.*bindings and pending registration attempts.*restart",
            result.stderr,
            re.IGNORECASE,
        )
        assert state.read_text() == "{"
        assert "listening on" not in result.stdout and '"port"' not in result.stdout
        listener.setblocking(False)
        with pytest.raises(BlockingIOError):
            listener.accept()
