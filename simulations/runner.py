import argparse
import asyncio
import importlib
import inspect
import json
import os
import ssl
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from operator_client import FailedExpectation, Operator
from scenario import core, gateway

SCENARIOS = Path(__file__).parent / "scenarios"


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
    fn, settings, core_url=None, gateway_url=None, ca=None, secret="", *, observe=None
):
    if bool(core_url) != bool(gateway_url):
        raise ValueError("--core and --gateway must be supplied together")
    async with AsyncExitStack() as stack:
        if core_url and gateway_url:
            tls = ssl.create_default_context(cafile=ca)
            operator = Operator(
                core_url,
                tls,
                os.getenv("ATLAS_API_KEY", ""),
                os.getenv("ATLAS_SESSION", ""),
            )
        else:
            secret = ""
            directory = Path(stack.enter_context(TemporaryDirectory()))
            core_url = await stack.enter_async_context(core(directory))
            gateway_url = await stack.enter_async_context(gateway(directory, core_url))
            operator = Operator(
                core_url, ssl.create_default_context(cafile=directory / "cert.pem")
            )
        if observe:
            await stack.enter_async_context(observe(operator, gateway_url))
        await stack.enter_async_context(operator.watch_picture())
        try:
            await fn(Run(operator, gateway_url, secret), **settings)
        except ExceptionGroup as group:
            cause = group
            while isinstance(cause, ExceptionGroup) and len(cause.exceptions) == 1:
                cause = cause.exceptions[0]
            if isinstance(cause, FailedExpectation):
                raise cause from None
            raise


def setting_defaults(fn):
    return {
        p.name: p.default for p in list(inspect.signature(fn).parameters.values())[1:]
    }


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
    connections = ("core", "gateway", "ca", "secret")
    commands = parser.add_subparsers(dest="name", required=True)
    for name in discover():
        fn = load(name)
        command = commands.add_parser(name)
        command.add_argument("--core")
        command.add_argument("--gateway")
        command.add_argument("--ca")
        command.add_argument("--secret", default=os.getenv("ATLAS_GATEWAY_SECRET", ""))
        for key, default in setting_defaults(fn).items():
            flag = key.replace("_", "-")
            if flag in connections or flag == "help":
                flag = "setting." + flag
            command.add_argument(
                "--" + flag,
                dest="setting." + key,
                metavar=key.upper(),
                default=default,
                type=parse_value(default),
            )
    args = vars(parser.parse_args())
    fn = load(args["name"])
    connection = [args[option] for option in connections]
    settings = {key: args["setting." + key] for key in setting_defaults(fn)}
    try:
        asyncio.run(execute(fn, settings, *connection, observe=cli_observer))
    except (ValueError, FailedExpectation, OSError) as error:
        parser.exit(1, f"{fn.__name__}: {error}\n")


if __name__ == "__main__":
    main()
