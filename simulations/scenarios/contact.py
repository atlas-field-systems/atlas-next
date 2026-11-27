import json
from uuid import uuid4

from websockets.asyncio.client import connect

from scenario import hello
from scenarios._tasks import expect_value, ids, new_id


def contact_for(picture, asset_id):
    return next(a["inContact"] for a in picture["assets"] if a["assetId"] == asset_id)


async def contact(run, timeout=30):
    operator = run.operator
    before = await ids(operator)
    greeting = json.loads(hello())
    greeting["record"].update(secret=run.secret, linkIdentity=str(uuid4()))
    greeting["record"]["description"]["commands"] = ["land"]

    async with connect(run.gateway) as first:
        await first.send(json.dumps(greeting))
        assert json.loads(await first.recv())["kind"] == "welcome"
        asset_id = await new_id(operator, before)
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
            operator, path, lambda rows: rows[0]["task"]["state"], "running"
        )
        first.transport.pause_reading()
        try:
            await expect_value(
                operator,
                "/picture",
                lambda p: contact_for(p, asset_id),
                False,
                timeout=timeout,
            )
            (row,) = await operator.request(path)
            assert row["stale"] and row["task"]["state"] == "running"
        finally:
            first.transport.resume_reading()

    async with connect(run.gateway) as second:
        await second.send(json.dumps(greeting))
        assert json.loads(await second.recv())["kind"] == "welcome"
        assert (
            json.loads(await second.recv())["record"]["tasks"][0]["task"]["taskId"]
            == task_id
        )
        await expect_value(
            operator,
            "/picture",
            lambda p: contact_for(p, asset_id),
            True,
        )
