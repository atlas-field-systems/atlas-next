from urllib.parse import urlencode

from scenarios._tasks import expect_value, registered_asset

ASSETS = "sensor"


async def report_thread(asset):
    thread = asset.new_observation_thread()
    samples = []
    for second, altitude, distance in [(1, 12, 400), (2, 15, 380), (3, 18, 365)]:
        asset.position = (42, -73, altitude)
        samples.append(
            {
                "observedAt": f"2026-11-29T12:00:0{second}.000Z",
                "detectedKind": "unknown",
                "sensor": "lidar",
                "description": "Cloud bank",
                "threadId": thread,
                "measurement": {
                    "type": "range",
                    "observer": asset.observer_position(),
                    "range": {"value": distance, "error": 2},
                },
            }
        )
    for record in [samples[0], samples[2], samples[1]]:
        await asset.observe(record)
    return samples


async def observation_thread(run):
    async with registered_asset(run, "sensor") as (asset_id, asset):
        samples = await report_thread(asset)
        thread = samples[0]["threadId"]
        query = urlencode({"assetId": asset_id, "threadId": thread})
        await expect_value(
            run.operator,
            f"/observations/history?{query}",
            lambda rows: [row["payload"] for row in rows],
            samples,
            name="Core returns all samples in observed-time order",
        )
        await expect_value(
            run.operator,
            "/picture",
            lambda view: [
                row["payload"]
                for row in view["observations"]
                if row.get("assetId") == asset_id
            ],
            [samples[-1]],
            name="The picture keeps the latest cloud observation",
        )
