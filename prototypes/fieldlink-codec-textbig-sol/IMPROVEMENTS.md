# Fieldlink codec text model size study

## 1. Static model size curve

Ratios are terminal-text bytes divided by UTF-8 bytes, including EOS and standalone byte padding. Held-out has 156 notes (6,819 UTF-8 bytes). Corpus has 477 notes (20,508 UTF-8 bytes) from the full-record run, including fixtures. Smaller ratios are better.

| Model target | Table bytes | Held-out | Corpus | Encode µs/note | Decode µs/note | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MASC | 123,583 | 44.01% | 41.75% | 32.5 [31.9–37.6] | 20.9 [20.3–23.9] | 181.1 |
| 128 KiB | 131,062 | 43.36% | 42.44% | 165.8 [160.0–183.3] | 165.3 [158.8–170.1] | 183.1 |
| 1 MB | 999,955 | 39.93% | 38.64% | 248.9 [235.8–336.2] | 246.4 [240.7–305.3] | 185.0 |
| 10 MB | 9,999,991 | 35.86% | 35.41% | 359.6 [357.4–366.9] | 376.0 [361.1–388.1] | 193.5 |
| 100 MB | 99,999,988 | 35.15% | 35.11% | 641.1 [613.8–650.2] | 635.4 [628.1–650.0] | 277.2 |
| Largest | 1,073,741,815 | 35.05% | 35.27% | 950.3 [937.9–1017.8] | 955.2 [945.4–993.3] | 1171.7 |

Node v24.22.2, Intel(R) Core(TM) i5-6500 CPU @ 3.20GHz, 4 logical CPUs, one-minute load 4.74 before the worker series. Median and [range] of five batch means after two warmups on 1,536 validation notes per model. Each batch encodes fresh and decodes the output, then checks equality. Time includes UTF-8 conversion, bit packing and allocating note-local state. RSS is the peak for an isolated process including Node, the table and the full-record checks. Timing excludes model load and network time. MASC bytes are its previous compact table estimate.

Process CPU time (encode/decode, median µs per note) was MASC 33.8/21.3, 128 KiB 166.2/167.3, 1 MB 249.1/248.4, 10 MB 360.8/378.5, 100 MB 641.5/637.3, Largest 950.9/956.1.

The 10 MB table accounts for 8.2 of the 9.0 percentage points gained on the held-out notes. The jump from 100 MB to 1 GiB gives 0.1 more points on held-out text and slightly increases the Atlas corpus byte ratio.

## 2. Tail at 51 bytes

Each cell gives share over 51 bytes / p95 bytes / max bytes / packets for the maximum. The last column counts packets beyond one across all records. The corpus includes 4,995 records, including 1,256 Observations, 362 Tasks, 302 Task queues and 362 Task state reports.

| D312/D313 bounded + D315 | Observation | Task | Task queue | Task state report | All records | Extra packets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MASC full pair | 2.79% / 46 / 126 / 3 | 1.38% / 36 / 88 / 2 | 0.00% / 8 / 8 / 1 | 1.38% / 20 / 110 / 3 | 0.90% / 35 / 126 / 3 | 48 |
| MASC counter only | 2.71% / 45 / 125 / 3 | 1.38% / 36 / 88 / 2 | 0.00% / 8 / 8 / 1 | 1.38% / 20 / 110 / 3 | 0.88% / 35 / 125 / 3 | 47 |
| 128 KiB counter only | 2.71% / 45 / 128 / 3 | 1.66% / 36 / 86 / 2 | 0.00% / 8 / 8 / 1 | 1.38% / 21 / 123 / 3 | 0.90% / 35 / 128 / 3 | 48 |
| 1 MB counter only | 2.47% / 44 / 113 / 3 | 1.38% / 34 / 82 / 2 | 0.00% / 8 / 8 / 1 | 1.10% / 19 / 105 / 3 | 0.80% / 34 / 113 / 3 | 42 |
| 10 MB counter only | 1.99% / 42 / 105 / 3 | 1.10% / 33 / 77 / 2 | 0.00% / 8 / 8 / 1 | 1.10% / 18 / 101 / 2 | 0.66% / 33 / 105 / 3 | 34 |
| 100 MB counter only | 1.99% / 43 / 105 / 3 | 1.10% / 33 / 78 / 2 | 0.00% / 8 / 8 / 1 | 0.83% / 18 / 103 / 3 | 0.64% / 33 / 105 / 3 | 34 |
| Largest counter only | 1.99% / 42 / 104 / 3 | 1.10% / 33 / 80 / 2 | 0.00% / 8 / 8 / 1 | 1.10% / 18 / 104 / 3 | 0.66% / 33 / 104 / 3 | 35 |

The previous bounded counter-only MASC row had 146 records above 51 bytes. D315 brought that to 44 with the same text model. The smallest measured tail was 100 MB, with 32 oversized records and 34 extra packets. D315 reuses the earlier ordered 1e-6° corner grid and keeps original corners if a collision would invalidate the ring. The largest measured corner displacement was 7.15 cm using the conservative 112,000 m/° scale. The existing D311/D314 containment checks and Protocol validation run on every decoded record.

## 3. Characters that fit by Observation shape

Each cell gives the median across the five longest generated descriptions, held constant across shapes and models. Counts are Unicode code points in the prefix before the first 51-byte miss. Each shape uses the same median-size generated fixture, chosen using its size without a description. A ≥ would mark a sample that reached its end before a miss.

| Shape | Bare B | Bare over 51 B | MASC | 128 KiB | 1 MB | 10 MB | 100 MB | Largest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| point circle | 18 | 0/395 | 88 | 90 | 96 | 112 | 111 | 119 |
| point ellipse | 21 | 0/112 | 77 | 80 | 84 | 96 | 99 | 102 |
| bearing | 23 | 0/215 | 74 | 76 | 80 | 92 | 95 | 96 |
| bearing-range | 26 | 0/224 | 68 | 70 | 72 | 80 | 83 | 88 |
| range | 22 | 0/97 | 76 | 80 | 84 | 95 | 98 | 98 |
| area | 29 | 0/207 | 56 | 57 | 60 | 74 | 75 | 80 |
| area on 5-decimal grid | 29 | 0/103 | 61 | 63 | 64 | 75 | 76 | 80 |
| area off grid | 29 | 0/104 | 60 | 60 | 64 | 74 | 76 | 80 |

## Selection and reproducibility

The static character model uses exact orders 0–8 and hashed orders 10, 12 and 16. Candidate tables can add a previous-word/current-prefix context. Sparse row counts use fixed-point interpolation into shorter contexts, with optional note-local repetition and separate case prediction. Each model has an explicit end symbol and an escape that quotes one byte. The text wrapper also quotes ill-formed UTF-16 so every JavaScript string can round-trip. Each record initializes fresh predictor and arithmetic state. A compressed-size-derived bound terminates malformed text streams. Valid note lengths have no fixed cap.

| Target | Frozen table | Prediction | Wiki validation | NOAA validation | Selection mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| 128 KiB | 128k | word context with repeat | 42.6% | 33.0% | 37.8% |
| 1 MB | 1m-char | interpolated with repeat | 37.1% | 25.0% | 31.0% |
| 10 MB | 10m-char | character with less backoff | 31.2% | 19.4% | 25.3% |
| 100 MB | 100m-char | character with more backoff | 26.9% | 16.4% | 21.7% |
| Largest | largest-char | character with more backoff | 25.3% | 15.3% | 20.3% |

Selection splits by Wikipedia article or NOAA episode. It uses the mean of the two validation byte ratios, with natural endings and sentence fragments. Held-out and Atlas corpus strings were used only in the final evaluation, after the settings were frozen. The training domains and synthetic Atlas sample limit how much these figures predict live notes.

The model is loaded from a little-endian binary and all wire probabilities and intervals use bounded integer arithmetic. Node’s exact integer products and floored divisions stay within exact IEEE-754 integer bounds. The word and long-context hashes use modulo-2³² arithmetic. A deployed build would pin one table and setting on both ends. Prototype tags select the record layout. Counter-only Observations use their existing Fieldlink maker context. The run verified decoding on Linux/x86-64.

The largest selected table is 1073.74 MB. See [MODEL-SOURCES.md](MODEL-SOURCES.md) for hashes and reproduction. The unchanged earlier methods and checks are retained in `results.json` and `report.html`.

Verification covered 34,965 new and 689,310 existing record round trips, plus 1,524 edge checks. 0 failed.
