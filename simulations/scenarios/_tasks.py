import asyncio
import json
import random
from contextlib import asynccontextmanager
from uuid import uuid4

from operator_client import FailedExpectation
from simulated_asset import simulated_asset


async def ids(operator):
    return {asset["assetId"] for asset in (await operator.picture())["assets"]}


async def new_id(operator, before, send_report):
    created = await ids(operator) - before
    if len(created) == 1:
        return created.pop()
    # Concurrent registrations hide which ID belongs to this socket. Match a
    # distinctive simulated reading in Core's log before sending any Commands.
    percent = random.uniform(50, 100)
    async with operator.events() as events, asyncio.timeout(8):
        await send_report({"kind": "battery", "payload": {"percent": percent}})
        async for message in events:
            event = json.loads(message)
            if (
                event.get("kind") == "battery"
                and event.get("payload") == {"percent": percent}
                and event.get("assetId") in created
            ):
                return event["assetId"]
    raise FailedExpectation("Core did not identify the newly registered Asset")


async def socket_asset_id(operator, before, socket):
    async def report(record):
        await socket.send(json.dumps({"kind": "report", "record": record}))

    return await new_id(operator, before, report)


@asynccontextmanager
async def registered_asset(run, kind, **options):
    before = await ids(run.operator)
    async with simulated_asset(
        run.gateway,
        asset_type=kind,
        secret=run.secret,
        link_identity=str(uuid4()),
        **options,
    ) as client:

        async def report(record):
            await client.send("report", record)

        yield await new_id(run.operator, before, report), client


@asynccontextmanager
async def quad(run, refuse=None):
    async with registered_asset(run, "quadcopter", refuse=refuse) as (asset_id, _):
        yield asset_id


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
