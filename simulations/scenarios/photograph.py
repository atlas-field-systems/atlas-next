from uuid import uuid4

from operator_client import FailedExpectation
from scenarios._tasks import expect_value, ids, new_id
from simulated_asset import simulated_asset

ASSETS = "quadcopter"


async def photograph(run):
    operator = run.operator
    before = await ids(operator)
    async with simulated_asset(
        run.gateway, secret=run.secret, link_identity=str(uuid4())
    ) as asset:
        asset_id = await new_id(operator, before)
        # Binary PGM photograph larger than 64 KiB.
        photo = b"P5\n256 256\n255\n" + bytes(range(256)) * 256
        object_id = await asset.upload("meadow.pgm", photo)
        seen = {"description": "Meadow", "latitude": 42, "longitude": -73}
        records = [{**seen, "objectId": object_id}, seen]
        for record in records:
            await asset.observe(record)
        await expect_value(
            operator,
            "/picture",
            lambda view: [
                row["payload"]
                for row in view["observations"]
                if row["assetId"] == asset_id
            ],
            records,
        )
        await expect_value(
            operator,
            "/picture",
            lambda view: [
                (row["name"], row["size"])
                for row in view["objects"]
                if row["objectId"] == object_id
            ],
            [("meadow.pgm", len(photo))],
        )
        if await operator.request(f"/objects/{object_id}/file") != photo:
            raise FailedExpectation("Downloaded meadow photograph differs from upload")
