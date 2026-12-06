import json
from datetime import datetime
from functools import cache
from math import isfinite

from jsonschema import Draft7Validator, FormatChecker, validators

from scenario import ROOT, protocol_registry


class UnreadablePicture(ValueError):
    pass


def is_finite_number(value):
    try:
        return isfinite(value)
    except OverflowError:
        # A JSON integer this large also overflows a JavaScript number.
        return False


RECORD_KEYS = {
    "gateways": ("gatewayId",),
    "assets": ("assetId",),
    "tasks": ("task", "taskId"),
    "taskQueues": ("assetId",),
    "observations": ("observationId",),
    "geoFeatures": ("featureId",),
    "objects": ("objectId",),
}


def record_id(collection, record):
    for field in RECORD_KEYS[collection]:
        record = record.get(field) if isinstance(record, dict) else None
    return record if isinstance(record, str) and record else None


def record_schema(required, optional=None):
    return {
        "type": "object",
        "required": list(required),
        "properties": required | (optional or {}),
    }


@cache
def row_validators():
    def definition(name):
        return json.loads((ROOT / f"protocol/definitions/{name}.json").read_text())

    identifier = {"type": "string", "minLength": 1}
    boolean = {"type": "boolean"}
    order = definition("tasks/task-queue")["properties"]["queue"]
    geo_feature = definition("map/geo-feature")
    geo_feature["properties"]["geometry"]["type"] = "object"
    geo_feature["additionalProperties"] = True
    descriptions = {
        "gateways": record_schema({"gatewayId": identifier, "inContact": boolean}),
        "assets": record_schema(
            {
                "assetId": identifier,
                "gatewayId": identifier,
                "inContact": {"type": ["null", "boolean"]},
                "description": {"$ref": "urn:atlas:asset-description"},
                "availableCommands": definition("asset/command-availability")[
                    "properties"
                ]["availableCommands"],
                "reports": record_schema(
                    {},
                    {
                        "position": definition("reports/position"),
                        "camera": definition("reports/camera"),
                        "battery": definition("reports/battery"),
                        "settings": {"type": "object", "additionalProperties": boolean},
                    },
                ),
                "requestedSettings": {
                    "type": "array",
                    "items": record_schema(
                        {
                            "name": {"const": "pause"},
                            "value": boolean,
                            "awaitingAsset": boolean,
                        }
                    ),
                },
            }
        ),
        "tasks": record_schema(
            {
                "task": definition("tasks/task"),
                "requests": record_schema({}, {"cancelRequested": {"const": True}}),
            },
            {"stale": boolean},
        ),
        "taskQueues": record_schema(
            {
                "assetId": identifier,
                "queue": order,
                "wanted": order,
                "awaitingAsset": boolean,
                "stale": boolean,
            }
        ),
        "observations": record_schema(
            {"observationId": identifier, "payload": {"$ref": "urn:atlas:observation"}},
            {
                "assetId": identifier,
                "pluginId": identifier,
                "area": {"$ref": "urn:atlas:observation-area"},
            },
        )
        | {"oneOf": [{"required": ["assetId"]}, {"required": ["pluginId"]}]},
        "objects": definition("map/object") | {"additionalProperties": True},
    }
    formats = FormatChecker()

    @formats.checks("utc-milliseconds", raises=ValueError)
    def utc_milliseconds(value):
        if isinstance(value, str):
            # Python's calendar starts at year 1. Year 400 shares year 0's leap day.
            stamp = "0400" + value[4:] if value.startswith("0000") else value
            datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S.%fZ")
        return True

    number_types = Draft7Validator.TYPE_CHECKER
    picture_validator = validators.extend(
        Draft7Validator,
        type_checker=number_types.redefine_many(
            {
                kind: lambda _checker, value, kind=kind: (
                    number_types.is_type(value, kind) and is_finite_number(value)
                )
                for kind in ("number", "integer")
            }
        ),
    )
    registry = protocol_registry()
    readers = {
        name: picture_validator(schema, registry=registry, format_checker=formats)
        for name, schema in descriptions.items()
    }
    readers["geoFeatures"] = picture_validator(geo_feature)
    return readers


def read_records(collection, rows, previous_records):
    if not isinstance(rows, list):
        raise UnreadablePicture(f"Unreadable Picture stream collection {collection}")
    validator = row_validators()[collection]
    for row in rows:
        key = record_id(collection, row)
        error = next(validator.iter_errors(row), None)
        if error is not None:
            path = ".".join(map(str, error.absolute_path)) or "record"
            raise UnreadablePicture(
                f"Unreadable Picture stream record {collection}/{key or '?'} at {path}: {error.message}"
            )
        if collection == "tasks":
            previous = previous_records.get(key)
            if (
                previous is not None
                and row["task"]["assetId"] != previous["task"]["assetId"]
            ):
                raise UnreadablePicture(
                    f"Unreadable Picture stream record {collection}/{key} at task.assetId: Task owner changed"
                )
        if collection == "observations" and "area" in row:
            area = row["area"]
            polygons = (
                [area["coordinates"]]
                if area["type"] == "Polygon"
                else area["coordinates"]
            )
            if any(ring[0] != ring[-1] for polygon in polygons for ring in polygon):
                raise UnreadablePicture(
                    f"Unreadable Picture stream record {collection}/{key} at area: open ring"
                )
        yield key, row


def apply_picture(picture, frame):
    if not isinstance(frame, dict):
        raise UnreadablePicture("Unreadable Picture stream message")
    if frame.get("type") == "picture":
        previous_tasks = (
            {record_id("tasks", row): row for row in picture["tasks"]}
            if picture is not None
            else {}
        )
        return {
            name: list(
                dict(read_records(name, frame.get(name), previous_tasks)).values()
            )
            for name in RECORD_KEYS
        }
    if frame.get("type") != "pictureChange" or picture is None:
        raise UnreadablePicture(
            "Expected a Picture stream snapshot or a change after it"
        )
    changed, removed = frame.get("changed"), frame.get("removed")
    if not isinstance(changed, dict) or not isinstance(removed, dict):
        raise UnreadablePicture("Unreadable Picture stream change")
    current = picture.copy()
    for collection in changed.keys() | removed.keys():
        if collection not in RECORD_KEYS:
            raise UnreadablePicture(f"Unknown Picture stream collection {collection}")
        deletions = removed.get(collection, [])
        if not isinstance(deletions, list) or any(
            not isinstance(key, str) or not key for key in deletions
        ):
            raise UnreadablePicture(
                f"Unreadable Picture stream removal in {collection}"
            )
        records = {record_id(collection, row): row for row in picture[collection]}
        for key in deletions:
            records.pop(key, None)
        records.update(read_records(collection, changed.get(collection, []), records))
        current[collection] = list(records.values())
    return current
