# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["tokenizers==0.23.3"]
# ///
"""Freeze the research pre-tokenizer's Unicode classes independently of Node's ICU version."""

from itertools import groupby
import json
from pathlib import Path
from tokenizers import Regex, pre_tokenizers


def char_class(points):
    def escape(point):
        return r"\u{" + format(point, "x") + "}"

    ranges = []
    for _, group in groupby(enumerate(points), key=lambda pair: pair[1] - pair[0]):
        values = [point for _, point in group]
        ranges.append(escape(values[0]) if len(values) == 1 else escape(values[0]) + "-" + escape(values[-1]))
    return "".join(ranges)


digits = pre_tokenizers.Digits(individual_digits=True)
classes = {}
for key, pattern in (("letter", r"\p{L}+"), ("number", r"\p{N}+"), ("space", r"\s+"), ("digit", None)):
    points = []
    split = pre_tokenizers.Split(Regex(pattern), behavior="removed", invert=True) if pattern else None
    for lo in range(0, 0x110000, 2048):
        if 0xD800 <= lo < 0xE000:
            continue
        block = "".join(map(chr, range(lo, lo + 2048)))
        if split:
            for _, (start, end) in split.pre_tokenize_str(block):
                points.extend(range(lo + start, lo + end))
        else:
            # Pad each scalar so the only isolated single-character pieces are digits.
            padded = "aa" + "aa".join(block) + "aa"
            points.extend(ord(piece) for piece, _ in digits.pre_tokenize_str(padded) if len(piece) == 1)
    classes[key] = char_class(points)
Path(__file__).with_suffix(".json").write_text(json.dumps(classes, indent=2) + "\n")
