import asyncio
from contextlib import asynccontextmanager
from uuid import uuid4

from operator_client import FailedExpectation
from simulated_asset import simulated_asset


async def ids(operator):
    return {asset["assetId"] for asset in (await operator.picture())["assets"]}


async def new_id(operator, before):
    created = await ids(operator) - before
    if len(created) != 1:
        raise FailedExpectation("Expected exactly one newly registered Asset")
    return created.pop()


@asynccontextmanager
async def quad(run, refuse=None):
    before = await ids(run.operator)
    async with simulated_asset(
        run.gateway, refuse, secret=run.secret, link_identity=str(uuid4())
    ):
        yield await new_id(run.operator, before)


async def expect_value(operator, path, select, expected, timeout=8):
    actual = "<no response>"
    try:
        async with asyncio.timeout(timeout):
            while True:
                actual = select(await operator.request(path))
                if actual == expected:
                    if operator.on_expect:
                        operator.on_expect(f"{path}: expected {expected!r}", True)
                    return
                await asyncio.sleep(0.03)
    except TimeoutError as error:
        if operator.on_expect:
            operator.on_expect(
                f"{path}: expected {expected!r}, received {actual!r}", False
            )
        raise FailedExpectation(
            f"{path}: expected {expected!r}, received {actual!r}"
        ) from error


async def task(operator, asset, command):
    created = await operator.send_task(asset, command)
    return "/tasks/" + created["taskId"]


async def expect_state(operator, path, state):
    await expect_value(operator, path, lambda row: row["task"]["state"], state)
