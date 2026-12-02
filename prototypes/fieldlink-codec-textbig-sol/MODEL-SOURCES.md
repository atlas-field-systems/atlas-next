# Static text model sources

This is the throwaway issue #110 prototype. All downloaded data, intermediate count tables, and packed models live in the ignored `.models/` directory.

| Corpus | Snapshot and license |
| --- | --- |
| Simple English Wikipedia | Wikimedia Foundation's November 2023 cleaned-text Parquet snapshot. The dataset card lists CC BY-SA 3.0 and GFDL with some content available only under Creative Commons. This is an open share-alike source. [Wikimedia dataset card](https://huggingface.co/datasets/wikimedia/wikipedia) |
| NOAA Storm Events | National Weather Service episode and event narratives from the 1996–2025 bulk details snapshots. NOAA describes government content as U.S. public domain unless annotated otherwise. [Bulk CSV source](https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/), [Narrative field definitions](https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/Storm-Data-Bulk-csv-Format.pdf), [NOAA reuse terms](https://www.noaa.gov/office-education/outreach-communication/faq) |
| MASC comparator | The existing frozen MASC model and word list. The MASC 500K archive URL and SHA-256 are pinned in [build-modern-model.py](build-modern-model.py). The earlier comparator records its license as CC BY 3.0 US. |

The source archives are pinned by [textbig-inputs.sha256](textbig-inputs.sha256). The first line is the Wiki Parquet download. Every other line names a NOAA archive relative to the bulk CSV URL. Hashes of prepared inputs, validation files, and packed tables are in [textbig-outputs.sha256](textbig-outputs.sha256).

## Rebuild and run

Run from this prototype folder with Node 24, zstd, a C++20 compiler, and uv. The long-order trainer processes peaked at 4.5 GiB of RAM per process. The extracted sources and packed tables require several GiB of local disk space.

```sh
mkdir -p .models/noaa
curl -fL -o .models/simple-20231101.parquet \
  https://huggingface.co/datasets/wikimedia/wikipedia/resolve/main/20231101.simple/train-00000-of-00001.parquet
awk '$2 ~ /^\.models\/noaa\// {print $2}' textbig-inputs.sha256 |
  while IFS= read -r archive; do
    curl -fL -o "$archive" "https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/${archive##*/}" || exit 1
  done
sha256sum -c textbig-inputs.sha256

UV_CACHE_DIR=.models/uv-cache uv venv --python 3.14.10 .models/venv
UV_CACHE_DIR=.models/uv-cache uv pip install --python .models/venv/bin/python pyarrow==23.0.1
.models/venv/bin/python prepare-textbig.py
g++ -std=c++20 -O3 -Wall -Wextra train-textbig.cpp -o .models/train-textbig
g++ -std=c++20 -O3 -Wall -Wextra pack-textbig.cpp -o .models/pack-textbig
seq 0 9 | xargs -P 3 -I ORDER .models/train-textbig ORDER 100 .models/wiki-train.txt .models/noaa-train.txt
seq 10 12 | xargs -P 2 -I ORDER .models/train-textbig ORDER 100 .models/wiki-train.txt .models/noaa-train.txt
.models/pack-textbig \
  128k 131072 1m 1000000 10m 10000000 100m 100000000 largest 1073741824 \
  128k-char 131072 1m-char 1000000 10m-char 10000000 100m-char 100000000 largest-char 1073741824
sha256sum -c textbig-outputs.sha256

npm ci
npm run select
npm run eval
```

The validation selection file records only the validation rankings. `npm run eval` uses the frozen winners and emits the Markdown report, JSON results and the earlier HTML report. It requires the selected packed files and the two validation files used for timing.

## What the trainer reads

The Parquet fields are article ID and cleaned text. NOAA is decoded as Latin-1 and uses each episode narrative once plus individual event narratives. The preprocessor hashes the article or episode ID into a separate validation split before extracting sentence-like lines. It normalizes whitespace and filters short lines or lines with fewer than half ASCII letters. Training uses 479,780,067 bytes after excluding line separators. Each validation source contributes 768 notes, with half eligible to be trimmed to shorter fragments. The selection script sees only those validation files and packed tables. The held-out and Atlas corpus files are read by the final evaluation.

The trainer observes ASCII letter case in a separate table. It groups digit values and quoted bytes in the model so they keep their exact value without multiplying context cardinality. It retains transitions seen at least twice. Rows are ranked by frequency, number of continuations, and order, with packed budgets enforced in bytes. The two data sources contribute their observed counts directly. Common phrases can recur across distinct documents or episodes.

A separate Node CPU profile during validation sampled 55,231 frames. The probability distribution loop accounted for 84% and sparse-row interpolation for 7%. The final timing run used unprofiled workers.
