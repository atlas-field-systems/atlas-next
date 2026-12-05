import pytest

from scenario import protocol_validator


@pytest.mark.parametrize(
    ("text", "valid"),
    [
        ("drain cover loose 🌲 é", True),
        ("two\tcolumns\nand\r\nlines", True),
        ("\U0003ffff", True),
        ("\U000c0000", True),
        ("drive\u0004cut out", False),
        ("page\fbreak", False),
        ("x\u0085", False),
        ("half \ud800", False),
        ("\U00040000", False),
        ("\U000bffff", False),
    ],
)
def test_python_checks_note_text_like_core(text: str, valid: bool):
    note = protocol_validator("urn:atlas:text").evolve(
        schema={"$ref": "urn:atlas:text#/definitions/note"}
    )
    assert note.is_valid(text) is valid
