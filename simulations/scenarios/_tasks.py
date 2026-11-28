import asyncio
import json
import random
from contextlib import asynccontextmanager
from uuid import uuid4

from simulated_asset import simulated_asset


async def ids(operator):
    return {asset["assetId"] for asset in (await operator.picture())["assets"]}


async def new_id(operator, before, report_battery):
    created = await ids(operator) - before
    if not created:
        operator.check("Core did not identify the newly registered Asset", False)
    # Even a single new ID can belong to another Asset. Confirm it through
    # a distinctive report from this socket before sending any Commands.
    deadline = asyncio.timeout(8)
    try:
        async with operator.events() as events, deadline:
            percent = await report_battery()
            async for message in events:
                event = json.loads(message)
                if (
                    event.get("kind") == "battery"
                    and event.get("payload") == {"percent": percent}
                    and event.get("assetId") in created
                ):
                    return event["assetId"]
    except TimeoutError:
        if not deadline.expired():
            raise
    operator.check("Core did not identify the newly registered Asset", False)


def initial_charge():
    return random.uniform(99.9, 100)


async def socket_asset_id(operator, before, socket, *, percent=None):
    async def report_battery():
        charge = initial_charge() if percent is None else percent
        await socket.send(
            json.dumps(
                {
                    "kind": "report",
                    "record": {"kind": "battery", "payload": {"percent": charge}},
                }
            )
        )
        return charge

    return await new_id(operator, before, report_battery)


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

        async def report_battery():
            charge = client.battery_percent()
            await client.send(
                "report", {"kind": "battery", "payload": {"percent": charge}}
            )
            return charge

        yield await new_id(run.operator, before, report_battery), client


@asynccontextmanager
async def quad(run, refuse=None):
    async with registered_asset(run, "quadcopter", refuse=refuse) as (asset_id, _):
        yield asset_id


async def expect_value(
    operator, path, select, expected, timeout: float = 8, *, name=None
):
    await operator.expect(
        name or f"{path}: expected {expected!r}",
        lambda value: select(value) == expected,
        path=path,
        timeout=timeout,
    )


async def task(operator, asset, command):
    created = await operator.send_task(asset, command)
    return "/tasks/" + created["taskId"]


async def expect_state(operator, path, state):
    await expect_value(operator, path, lambda row: row["task"]["state"], state)
