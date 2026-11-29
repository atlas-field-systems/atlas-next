from datetime import UTC, datetime

from scenarios._tasks import expect_value, registered_asset

ASSETS = "sensor"


def measurement_type(payload):
    return payload["measurement"]["type"]


def sample_forms(asset):
    observer = asset.observer_position()
    bearing = {"observer": observer, "azimuth": {"value": 12, "error": 2}}
    distance = {"value": 20, "error": 3}
    return [
        {
            "type": "point",
            "latitude": 42,
            "longitude": -73,
            "horizontalError": {
                "type": "ellipse",
                "semiMajor": 5,
                "semiMinor": 2,
                "orientation": 30,
            },
        },
        {"type": "bearing", **bearing, "elevation": {"value": -3, "error": 1}},
        {"type": "bearing-range", **bearing, "range": distance},
        {"type": "range", "observer": observer, "range": distance},
        {
            "type": "area",
            "corners": [
                {"latitude": 42, "longitude": -73},
                {"latitude": 42, "longitude": -72},
                {"latitude": 41, "longitude": -73},
            ],
            "altitudeBand": {"bottom": 10, "top": 20},
        },
    ]


async def observation_forms(run):
    async with registered_asset(run, "sensor") as (asset_id, asset):
        asset.position = (42, -73, 50)
        observed_at = (
            datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        )
        records = []
        for measurement in sample_forms(asset):
            record = {
                "observedAt": observed_at,
                "detectedKind": "unknown",
                "sensor": "other",
                "measurement": measurement,
            }
            records.append(record)
            await asset.observe(record)
        await expect_value(
            run.operator,
            "/picture",
            lambda picture: sorted(
                (
                    row["payload"]
                    for row in picture["observations"]
                    if row.get("assetId") == asset_id
                ),
                key=measurement_type,
            ),
            sorted(records, key=measurement_type),
            name="Core preserves all five measurements from the sensor",
        )
