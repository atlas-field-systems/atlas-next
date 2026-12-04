import json
from uuid import uuid4

from scenario import connect_asset, handshake, hello
from scenarios._tasks import expect_value, ids, socket_asset_id

ASSETS = "quadcopter"


def contact_for(picture, asset_id):
    return next(a["inContact"] for a in picture["assets"] if a["assetId"] == asset_id)


async def contact(run, timeout=30):
    operator = run.operator
    before = await ids(operator)
    greeting = json.loads(hello())
    greeting["record"].update(secret=run.secret, linkIdentity=str(uuid4()))
    greeting["record"]["description"]["commands"] = ["land"]
    greeting["record"]["availableCommands"] = ["land"]

    async with connect_asset(run.gateway) as first:
        await handshake(first, json.dumps(greeting))
        asset_id = await socket_asset_id(operator, before, first)
        path = f"/assets/{asset_id}/tasks"
        task = await operator.send_task(asset_id, {"name": "land"})
        task_id = task["taskId"]
        await first.send(json.dumps({"kind": "queue", "record": {"queue": [task_id]}}))
        await first.send(
            json.dumps(
                {
                    "kind": "taskState",
                    "record": {"taskId": task_id, "state": "running"},
                }
            )
        )
        await expect_value(
            operator,
            f"/tasks/{task_id}",
            lambda row: row["task"]["state"],
            "running",
            name="task starts running",
        )
        first.transport.pause_reading()
        try:
            await expect_value(
                operator,
                "/picture",
                lambda p: contact_for(p, asset_id),
                False,
                timeout=timeout,
                name="Core detects lost contact",
            )
            (row,) = await operator.request(path)
            operator.check(
                "disconnected task is stale and running",
                row["stale"] and row["task"]["state"] == "running",
            )
        finally:
            first.transport.resume_reading()

    async with connect_asset(run.gateway) as second:
        await handshake(second, json.dumps(greeting))
        await expect_value(
            operator,
            "/picture",
            lambda p: contact_for(p, asset_id),
            True,
            name="Core restores contact",
        )
        (row,) = await operator.request(path)
        operator.check(
            "reconnected task retains its ID and is current",
            row["task"]["taskId"] == task_id and (not row.get("stale")),
        )
