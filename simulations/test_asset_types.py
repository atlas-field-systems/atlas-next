import asyncio

from runner import execute, load


def test_asset_types():
    asyncio.run(execute(load("asset_types"), {}))


def test_fixed_wing():
    asyncio.run(execute(load("fixed_wing"), {}))


def test_command_overrides():
    asyncio.run(execute(load("command_overrides"), {}))
