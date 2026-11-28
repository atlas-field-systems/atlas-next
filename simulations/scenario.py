import asyncio
import json
import os
import ssl
import subprocess
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen

from jsonschema import Draft7Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7
from websockets.asyncio.client import connect

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "protocol/package.json").read_text())["version"]


@asynccontextmanager
async def process(script: str, directory: Path, *args: str):
    child = await asyncio.create_subprocess_exec(
        "node",
        ROOT / script,
        *args,
        cwd=directory,
        env={**os.environ, "NODE_EXTRA_CA_CERTS": str(directory / "cert.pem")},
        stdout=asyncio.subprocess.PIPE,
    )
    try:
        assert child.stdout
        address = json.loads(await asyncio.wait_for(child.stdout.readline(), 15))
        yield address["port"]
    finally:
        if child.returncode is None:
            child.terminate()
        await child.wait()


@asynccontextmanager
async def core(directory: Path):
    await asyncio.to_thread(
        subprocess.run,
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
            "-keyout",
            "key.pem",
            "-out",
            "cert.pem",
        ],
        cwd=directory,
        check=True,
        stderr=subprocess.DEVNULL,
    )
    (directory / "settings.json").write_text('{"open":true}')
    async with process("simulations/open-core.mjs", directory) as port:
        yield f"https://127.0.0.1:{port}"


@asynccontextmanager
async def gateway(directory: Path, url: str, secret: str = "", **ip_settings):
    settings = directory / "gateway.json"
    settings.write_text(
        json.dumps(
            {
                "coreUrl": url,
                "apiKey": "",
                "ip": {"host": "127.0.0.1", "port": 0, "secret": secret, **ip_settings},
            }
        )
    )
    async with process("gateway/headless.ts", directory, str(settings)) as port:
        yield f"ws://127.0.0.1:{port}"


def picture(url: str, directory: Path):
    request = Request(url + "/picture", headers={"Atlas-Protocol-Version": VERSION})
    with urlopen(
        request,
        context=ssl.create_default_context(cafile=directory / "cert.pem"),
        timeout=5,
    ) as response:
        return json.load(response)


def hello(version: str = VERSION, *, identity: str = "quad-1", secret: str = ""):
    description = {
        "type": "quadcopter",
        "reports": ["position", "battery", "setting"],
        "commands": [],
        "settings": ["pause"],
    }
    schemas = [
        json.loads(file.read_text())
        for file in (ROOT / "protocol/definitions").rglob("*.json")
    ]
    registry = Registry().with_resources(
        [
            (
                schema["$id"],
                Resource.from_contents(schema, default_specification=DRAFT7),
            )
            for schema in schemas
            if "$id" in schema
        ]
    )
    Draft7Validator(
        registry.contents("urn:atlas:asset-description"), registry=registry
    ).validate(description)
    return json.dumps(
        {
            "kind": "hello",
            "record": {
                "protocolVersion": version,
                "linkIdentity": identity,
                "secret": secret,
                "description": description,
            },
        }
    )


def connect_asset(link: str):
    # The Gateway sends the entire Task history in one state message.
    return connect(link, max_size=None)


async def handshake(socket, greeting: str):
    await socket.send(greeting)
    async with asyncio.timeout(10):
        welcome = json.loads(await socket.recv())
        if welcome != {"kind": "welcome", "record": {}}:
            raise ValueError(f"Expected welcome, received {welcome!r}")
        state = json.loads(await socket.recv())
        if state["kind"] != "state":
            raise ValueError(f"Expected state, received {state!r}")
        return state["record"]


async def registration(url: str, link: str, directory: Path):
    async with connect_asset(link) as socket:
        assert await handshake(socket, hello()) == {
            "wantedOrder": [],
            "tasks": [],
            "settings": [],
        }
        assets = picture(url, directory)["assets"]
        assert [asset["description"]["type"] for asset in assets] == ["quadcopter"]


async def run(scenario: Callable[[str, str, Path], Awaitable[None]]):
    with TemporaryDirectory() as temporary:
        directory = Path(temporary)
        async with core(directory) as url, gateway(directory, url) as link:
            async with asyncio.timeout(15):
                await scenario(url, link, directory)


if __name__ == "__main__":
    asyncio.run(run(registration))
