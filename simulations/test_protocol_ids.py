import pytest

from scenario import protocol_validator


@pytest.mark.parametrize(
    ("kind", "value"),
    [("assetId", "A1"), ("taskId", "T42"), ("objectId", "O7"), ("threadId", "A7.12")],
)
def test_python_checks_short_ids_like_core(kind: str, value: str):
    definition = protocol_validator("urn:atlas:ids").evolve(
        schema={"$ref": f"urn:atlas:ids#/definitions/{kind}"}
    )
    assert definition.is_valid(value)
    assert not definition.is_valid(value + "\n")
