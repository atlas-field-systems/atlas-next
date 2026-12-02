"""Build separate training and validation files from the pinned public sources."""
import csv
import gzip
import hashlib
import random
import re
import sys
from pathlib import Path

import pyarrow.parquet as parquet

models = Path(".models")
sentence_break = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
letters = re.compile(r"[a-zA-Z]")
rng = random.Random(315)


def sentences(text):
    for paragraph in text.splitlines():
        for phrase in sentence_break.split(" ".join(paragraph.split())):
            if len(phrase) >= 20 and len(letters.findall(phrase)) * 2 >= len(phrase):
                yield phrase


def is_validation(key):
    return int.from_bytes(hashlib.sha256(key.encode()).digest()[:4], "little") % 101 == 0


def prepare(source, documents):
    validation = []
    with (models / f"{source}-train.txt").open("w", encoding="utf-8", newline="\n") as train:
        for key, document in documents:
            split = is_validation(key)
            for phrase in sentences(document):
                if not split:
                    print(phrase, file=train)
                elif len(phrase) >= 30:
                    # Half natural endings, half short fragments with incidental note punctuation.
                    if rng.randrange(2):
                        phrase = phrase[:rng.randint(24, 160)].rsplit(" ", 1)[0]
                    validation.append(phrase)
    selected = rng.sample(validation, min(768, len(validation)))
    (models / f"{source}-validation.txt").write_text("\n".join(selected) + "\n", encoding="utf-8")
    print(source, (models / f"{source}-train.txt").stat().st_size, len(selected), flush=True)


def wiki():
    dump = parquet.ParquetFile(models / "simple-20231101.parquet")
    for batch in dump.iter_batches(batch_size=2048, columns=["id", "text"]):
        for row in batch.to_pylist():
            yield "wiki/" + row["id"], row["text"]


def noaa():
    episodes = set()
    for path in sorted((models / "noaa").glob("*.csv.gz")):
        with gzip.open(path, "rt", encoding="latin-1", newline="") as csv_file:
            for row in csv.DictReader(csv_file):
                episode = row["EPISODE_ID"]
                key = "noaa/" + episode
                if episode not in episodes and row["EPISODE_NARRATIVE"]:
                    episodes.add(episode)
                    yield key, row["EPISODE_NARRATIVE"]
                if row["EVENT_NARRATIVE"]:
                    yield key, row["EVENT_NARRATIVE"]


sources = {"wiki": wiki, "noaa": noaa}
for source in sys.argv[1:] or sources:
    prepare(source, sources[source]())
