import asyncio
import json
import os
import re
import shlex
import ssl
import subprocess
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory, mkdtemp
from urllib.request import Request, urlopen

from jsonschema import Draft7Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7
from websockets.asyncio.client import connect

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "protocol/package.json").read_text())["version"]
ASSET_ID_PATTERN = re.compile(
    json.loads((ROOT / "protocol/definitions/ids.json").read_text())["definitions"][
        "assetId"
    ]["pattern"]
)


def copy_core_logs(runs, destination: Path) -> None:
    for run in runs:
        for name in ("events.jsonl", "diagnostic.log"):
            source = run / name
            if source.is_file():
                target = destination / "runs" / run.name / name
                target.parent.mkdir(parents=True, exist_ok=True)
                copyfile(source, target)


@asynccontextmanager
async def process(script: str, directory: Path, *args: str, retain_artifact=True):
    artifact_dir = os.getenv("ATLAS_TEST_ARTIFACT_DIR")
    test = os.getenv("PYTEST_CURRENT_TEST", "").rsplit(" (", 1)[0]
    retain = (
        retain_artifact
        and script == "simulations/open-core.mjs"
        and test
        and artifact_dir
    )
    runs = directory / "runs"
    prior_runs = set(runs.glob("*")) if retain else set()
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
        if retain and artifact_dir:
            created = set(runs.glob("*")) - prior_runs
            if created:
                destination = Path(artifact_dir)
                destination.mkdir(parents=True, exist_ok=True)
                artifact = Path(mkdtemp(prefix="core-test-", dir=destination))
                command = shlex.join(["uv", "run", "--no-sync", "pytest", "-q", test])
                manifest = {"test": test, "cwd": "simulations", "rerun": command}
                (artifact / "manifest.json").write_text(
                    json.dumps(manifest, indent=2) + "\n"
                )
                copy_core_logs(sorted(created), artifact)


@asynccontextmanager
async def core(directory: Path, *, retain_artifact=True):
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
    async with process(
        "simulations/open-core.mjs", directory, retain_artifact=retain_artifact
    ) as port:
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
    async with process(
        "gateway/cli.ts", directory, str(settings), "--headless"
    ) as port:
        yield f"ws://127.0.0.1:{port}"


def picture(url: str, directory: Path):
    request = Request(url + "/picture", headers={"Atlas-Protocol-Version": VERSION})
    with urlopen(
        request,
        context=ssl.create_default_context(cafile=directory / "cert.pem"),
        timeout=5,
    ) as response:
        return json.load(response)


def protocol_registry() -> Registry:
    schemas = [
        json.loads(file.read_text())
        for file in (ROOT / "protocol/definitions").rglob("*.json")
    ]
    return Registry().with_resources(
        [
            (
                schema["$id"],
                Resource.from_contents(schema, default_specification=DRAFT7),
            )
            for schema in schemas
            if "$id" in schema
        ]
    )


def protocol_validator(schema_id: str) -> Draft7Validator:
    registry = protocol_registry()
    return Draft7Validator(registry.contents(schema_id), registry=registry)


def hello(version: str = VERSION, *, identity: str = "quad-1", secret: str = ""):
    description = {
        "type": "quadcopter",
        "reports": ["position", "battery", "setting"],
        "commands": [],
        "settings": ["pause"],
    }
    protocol_validator("urn:atlas:asset-description").validate(description)
    return json.dumps(
        {
            "kind": "hello",
            "record": {
                "protocolVersion": version,
                "linkIdentity": identity,
                "secret": secret,
                "description": description,
                "availableCommands": [],
            },
        }
    )


def observation_timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def point_observation(description: str, latitude: float, longitude: float, sensor: str):
    return {
        "description": description,
        "observedAt": observation_timestamp(),
        "detectedKind": "unknown",
        "sensor": sensor,
        "measurement": {
            "type": "point",
            "latitude": latitude,
            "longitude": longitude,
            "horizontalError": {"type": "circle", "radius": 1},
        },
    }


def connect_asset(link: str):
    # The Gateway sends the entire Task history in one state message.
    return connect(link, max_size=None)


def welcome_asset_id(frame: object) -> str:
    if isinstance(frame, dict) and frame.get("kind") == "welcome":
        record = frame.get("record")
        asset_id = record.get("assetId") if isinstance(record, dict) else None
        if isinstance(asset_id, str) and ASSET_ID_PATTERN.fullmatch(asset_id):
            return asset_id
    raise ValueError(f"Expected welcome with an Asset ID, received {frame!r}")


async def handshake(socket, greeting: str):
    await socket.send(greeting)
    async with asyncio.timeout(10):
        welcome_asset_id(json.loads(await socket.recv()))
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
