"""Rebuild the fixed Fieldlink text table with the Python standard library."""

import argparse
import hashlib
import io
import re
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

SOURCE = "https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/brown.zip"
ARCHIVE_SHA = "9b275f9b3b95d7bd66ccfb7cd259f445a13bbe5d1f4107aba09fd3e8364bafa6"
TEXT_SHA = "98735c1784950ee68634b30d973cb5ec9859b223817b220820aff6d2e746970b"
TABLE_SHA = "372229a97dce6d77d25721908cd04c0f2909977ec85b97144f91c1827ccaba54"
ORDER, CUT, BYTE_LIMIT = 5, 10, 6_200_000


def verify(label, data, expected):
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise ValueError(f"{label} SHA-256 {actual}, expected {expected}")


def training_text(archive):
    sentences = []
    with zipfile.ZipFile(io.BytesIO(archive)) as corpus:
        for name in sorted(corpus.namelist()):
            if not re.fullmatch(r"brown/c[a-z]\d\d", name):
                continue
            for line in corpus.read(name).decode("ascii").splitlines():
                words = [token.rsplit("/", 1)[0] for token in line.split() if "/" in token]
                text = re.sub(r" +([.,!?;:%)])", r"\1", " ".join(words))
                text = text.replace("( ", "(").replace("`` ", '"').replace(" ''", '"')
                if text:
                    sentences.append(text)
    return "\n".join(sentences).encode("ascii")


def varint(value):
    while value >= 128:
        yield 128 + value % 128
        value //= 128
    yield value


def train(text):
    contexts = defaultdict(Counter)
    seen = 0
    for line in text.split(b"\n"):
        if seen >= BYTE_LIMIT:
            break
        # Include the whole last sentence crossing the cap, as in the research.
        seen += len(line) + 1
        for offset in range(len(line) + 1):
            symbol = line[offset] if offset < len(line) else 256
            for order in range(min(offset, ORDER) + 1):
                history = line[offset - order : offset]
                key = (1 << (8 * order)) + int.from_bytes(history, "big")
                contexts[key][symbol] += 1

    kept = sorted(key for key, counts in contexts.items() if counts.total() >= CUT)
    table = bytearray([ORDER, CUT])
    table.extend(varint(len(kept)))
    previous = 0
    for key in kept:
        table.extend(varint(key - previous))
        previous = key
        counts = contexts[key]
        table.extend(varint(len(counts)))
        for symbol, count in sorted(counts.items()):
            table.extend(varint(symbol))
            table.extend(varint(count))
    return table


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="local brown.zip (default: download)")
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("medium.table"))
    args = parser.parse_args()
    if args.archive:
        archive = args.archive.read_bytes()
    else:
        with urllib.request.urlopen(SOURCE) as response:
            archive = response.read()
    verify("brown.zip", archive, ARCHIVE_SHA)
    text = training_text(archive)
    verify("training text", text, TEXT_SHA)
    table = train(text)
    verify("medium.table", table, TABLE_SHA)
    args.output.write_bytes(table)
    print(f"{args.output}  {len(table)} bytes  SHA-256 {TABLE_SHA}")
