from scenario import point_observation
from scenarios._tasks import expect_value, registered_asset

ASSETS = "quadcopter"


async def photograph(run):
    operator = run.operator
    async with registered_asset(run, "quadcopter") as (asset_id, asset):
        # Binary PGM photograph larger than 64 KiB.
        photo = b"P5\n256 256\n255\n" + bytes(range(256)) * 256
        expectation = "Gateway acknowledges the photograph upload"
        try:
            object_id = await asset.upload("meadow.pgm", photo)
        except TimeoutError:
            operator.check(expectation, False)
            raise
        operator.check(expectation, True)
        seen = point_observation("Meadow", 42, -73, "camera")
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
            name="Core shows both observations",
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
            name="Core lists the photograph and its size",
        )
        await operator.expect(
            "downloaded photograph matches upload",
            lambda data: data == photo,
            path=f"/objects/{object_id}/file",
        )
