import argparse
import asyncio
import importlib
import inspect
import json
import os
import shlex
import ssl
from contextlib import AsyncExitStack, asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from operator_client import FailedExpectation, Operator
from scenario import core, gateway
from scenario_artifact import redact, safe_settings, scenario_artifact

SCENARIOS = Path(__file__).parent / "scenarios"
CONNECTION_OPTIONS = ("core", "gateway", "ca", "secret")
scenario_completions: ContextVar[set[str] | None] = ContextVar(
    "scenario_completions", default=None
)


@dataclass
class Run:
    operator: Operator
    gateway: str
    secret: str


def discover():
    return sorted(p.stem for p in SCENARIOS.glob("*.py") if not p.name.startswith("_"))


def scenario_assets(name: str) -> str:
    assets = getattr(importlib.import_module(f"scenarios.{name}"), "ASSETS", None)
    if not isinstance(assets, str) or not assets.strip():
        return "Unspecified"
    return assets


def load(name: str):
    if name not in discover():
        raise ValueError(f"Unknown scenario {name}")
    fn = getattr(importlib.import_module(f"scenarios.{name}"), name)
    if not inspect.iscoroutinefunction(fn):
        raise ValueError(f"{name} must be async")
    return fn


async def execute(
    fn,
    settings,
    core_url=None,
    gateway_url=None,
    ca=None,
    secret="",
    *,
    observe=None,
    gateway_tolerance_ms: int | None = None,
):
    if bool(core_url) != bool(gateway_url):
        raise ValueError("--core and --gateway must be supplied together")
    if gateway_tolerance_ms is not None and gateway_url:
        raise ValueError("Gateway tolerance applies only to the temporary Gateway")
    completed = scenario_completions.get()
    artifact_dir = os.getenv("ATLAS_TEST_ARTIFACT_DIR")
    name = getattr(fn, "__name__", "")
    module = f"scenarios.{name}"
    named = (
        (completed is not None or bool(artifact_dir))
        and getattr(fn, "__module__", "") == module
        and name in discover()
        and fn is getattr(importlib.import_module(module), name, None)
    )
    async with AsyncExitStack() as stack:
        directory = None
        key = session = ""
        if core_url and gateway_url:
            key = os.getenv("ATLAS_API_KEY", "")
            session = os.getenv("ATLAS_SESSION", "")
        else:
            secret = ""
            directory = Path(stack.enter_context(TemporaryDirectory()))
        record_expectation = None
        if named and artifact_dir:
            secrets = tuple(
                sorted(
                    filter(None, (key, session, secret, core_url, gateway_url, ca)),
                    key=len,
                    reverse=True,
                )
            )
            defaults = setting_defaults(fn)
            effective = safe_settings({**defaults, **settings}, secrets)
            rerun = rerun_command(
                name,
                effective,
                defaults,
                live=directory is None,
                ca=bool(ca),
                secrets=secrets,
            )
            record_expectation = stack.enter_context(
                scenario_artifact(
                    Path(artifact_dir),
                    name,
                    effective,
                    rerun,
                    directory=directory,
                    gateway_tolerance_ms=gateway_tolerance_ms,
                    secrets=secrets,
                )
            )
        if directory is not None:
            core_url = await stack.enter_async_context(
                core(directory, retain_artifact=record_expectation is None)
            )
            start_gateway = (
                gateway(directory, core_url)
                if gateway_tolerance_ms is None
                else gateway(directory, core_url, toleranceMs=gateway_tolerance_ms)
            )
            gateway_url = await stack.enter_async_context(start_gateway)
            ca = str(directory / "cert.pem")
        assert core_url and gateway_url
        operator = Operator(
            core_url, ssl.create_default_context(cafile=ca), key, session
        )
        if observe:
            await stack.enter_async_context(observe(operator, gateway_url))
        if record_expectation is not None:
            on_expect = operator.on_expect

            def report(name, passed):
                record_expectation(name, passed)
                if on_expect is not None:
                    on_expect(name, passed)

            operator.on_expect = report
        reader = await stack.enter_async_context(operator.watch_picture())
        scenario = asyncio.create_task(
            fn(Run(operator, gateway_url, secret), **settings)
        )
        try:
            await asyncio.wait((reader, scenario), return_when=asyncio.FIRST_COMPLETED)
            if reader.done():
                await reader
            await scenario
        except ExceptionGroup as group:
            cause = group
            while isinstance(cause, ExceptionGroup) and len(cause.exceptions) == 1:
                cause = cause.exceptions[0]
            if isinstance(cause, FailedExpectation):
                raise cause from None
            raise
        finally:
            if not scenario.done():
                scenario.cancel()
            await asyncio.gather(scenario, return_exceptions=True)
    if named and completed is not None:
        completed.add(name)


def setting_defaults(fn):
    return {
        p.name: p.default for p in list(inspect.signature(fn).parameters.values())[1:]
    }


def setting_flag(key):
    flag = key.replace("_", "-")
    return "--setting." + flag if flag in (*CONNECTION_OPTIONS, "help") else "--" + flag


def rerun_command(
    name, settings, defaults, *, live: bool, ca: bool, secrets: tuple[str, ...]
):
    test = os.getenv("PYTEST_CURRENT_TEST", "").removesuffix(" (call)")
    if test:
        return shlex.join(
            ["uv", "run", "--no-sync", "pytest", "-q", redact(test, secrets)]
        )
    arguments = ["uv", "run", "--no-sync", "python", "runner.py", name]
    arguments.extend(
        f"{setting_flag(key)}={value if isinstance(defaults.get(key), str) else json.dumps(value)}"
        for key, value in settings.items()
    )
    command = shlex.join(arguments)
    if live:
        command += ' --core "${ATLAS_CORE_URL:?}" --gateway "${ATLAS_GATEWAY_URL:?}"'
        if ca:
            command += ' --ca "${ATLAS_CA:?}"'
    return command


def parse_value(default):
    if default is None:
        return json.loads
    if isinstance(default, str):
        return str

    def parse(raw):
        value = json.loads(raw)
        if isinstance(default, float) and type(value) is int:
            return float(value)
        if type(value) is not type(default):
            raise ValueError(f"expected {type(default).__name__}")
        return value

    return parse


@asynccontextmanager
async def cli_observer(operator, gateway_url):
    def report(name, passed):
        if passed:
            print(f"Passed: {name}", flush=True)

    operator.on_expect = report
    yield


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="name", required=True)
    for name in discover():
        fn = load(name)
        command = commands.add_parser(name)
        command.add_argument("--core")
        command.add_argument("--gateway")
        command.add_argument("--ca")
        command.add_argument("--secret", default=os.getenv("ATLAS_GATEWAY_SECRET", ""))
        for key, default in setting_defaults(fn).items():
            command.add_argument(
                setting_flag(key),
                dest="setting." + key,
                metavar=key.upper(),
                default=default,
                type=parse_value(default),
            )
    args = vars(parser.parse_args())
    fn = load(args["name"])
    connection = [args[option] for option in CONNECTION_OPTIONS]
    settings = {key: args["setting." + key] for key in setting_defaults(fn)}
    try:
        asyncio.run(execute(fn, settings, *connection, observe=cli_observer))
    except (ValueError, FailedExpectation, OSError) as error:
        parser.exit(1, f"{fn.__name__}: {error}\n")


if __name__ == "__main__":
    main()
