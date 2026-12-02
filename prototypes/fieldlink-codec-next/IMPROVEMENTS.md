# Fieldlink codec next

Each cell shows share over 51 B / p95 bytes / maximum bytes / packets for that maximum. The strongest bounded Observation result moves from 16 to 5 oversized records out of 300. Proposed Core IDs are labeled throughout.

## Bounded with proposed Core IDs

| Layout | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Previous tail best | 5.3% / 52 / 77 / 2 | 2.0% / 37 / 58 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Combined layouts | 5.3% / 52 / 77 / 2 | 2.0% / 34 / 55 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Modern text | 5.3% / 52 / 73 / 2 | 2.0% / 33 / 53 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 20 / 35 / 1 |
| Mixed contexts ≤32 KiB | 5.0% / 51 / 71 / 2 | 0.0% / 33 / 51 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 20 / 33 / 1 |
| Mixed contexts ≤128 KiB | 4.7% / 50 / 67 / 2 | 0.0% / 33 / 48 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 18 / 30 / 1 |
| Static word list ≤128 KiB | 3.3% / 47 / 63 / 2 | 0.0% / 33 / 48 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 30 / 1 |
| Wider static word list ≤128 KiB | 2.3% / 46 / 61 / 2 | 0.0% / 33 / 44 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 18 / 26 / 1 |
| Terminal sparse contexts | 3.7% / 51 / 66 / 2 | 0.0% / 33 / 50 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 31 / 1 |
| Terminal sparse word list | 4.7% / 51 / 66 / 2 | 0.0% / 33 / 51 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 32 / 1 |
| Terminal mixed contexts | 3.7% / 49 / 65 / 2 | 0.0% / 31 / 47 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 29 / 1 |
| Terminal 384-word list | 3.0% / 46 / 61 / 2 | 0.0% / 31 / 47 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 28 / 1 |
| Terminal text | 2.0% / 44 / 59 / 2 | 0.0% / 32 / 43 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 25 / 1 |
| Queue signed gaps | 2.0% / 44 / 59 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 9 / 10 / 1 | 0.0% / 17 / 25 / 1 |
| Queue runs | 2.0% / 44 / 59 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Queue shortest form | 2.0% / 44 / 59 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Relative ID pair | 2.0% / 44 / 59 / 2 | 0.0% / 30 / 42 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Compact bound indices | 2.0% / 44 / 56 / 2 | 0.0% / 30 / 42 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Atlas next best | 1.7% / 44 / 56 / 2 | 0.0% / 30 / 42 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |

## Bounded with current fields

| Layout | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Previous tail best | 12.0% / 62 / 95 / 2 | 46.7% / 65 / 87 / 2 | 59.7% / 357 / 502 / 10 | 0.0% / 35 / 51 / 1 |
| Combined layouts | 11.3% / 61 / 94 / 2 | 11.7% / 61 / 82 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 34 / 50 / 1 |
| Modern text | 10.7% / 58 / 90 / 2 | 11.7% / 60 / 80 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 48 / 1 |
| Mixed contexts ≤32 KiB | 10.7% / 57 / 88 / 2 | 11.7% / 60 / 78 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 46 / 1 |
| Mixed contexts ≤128 KiB | 9.7% / 56 / 84 / 2 | 11.7% / 59 / 75 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 43 / 1 |
| Static word list ≤128 KiB | 8.0% / 54 / 80 / 2 | 11.7% / 59 / 75 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 32 / 43 / 1 |
| Wider static word list ≤128 KiB | 7.3% / 54 / 78 / 2 | 11.3% / 60 / 71 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 39 / 1 |
| Terminal sparse contexts | 8.3% / 56 / 83 / 2 | 11.7% / 60 / 76 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 32 / 45 / 1 |
| Terminal sparse word list | 9.0% / 56 / 84 / 2 | 11.7% / 60 / 78 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 46 / 1 |
| Terminal mixed contexts | 7.0% / 54 / 82 / 2 | 11.7% / 58 / 74 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 42 / 1 |
| Terminal 384-word list | 7.3% / 53 / 79 / 2 | 11.7% / 58 / 73 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 42 / 1 |
| Terminal text | 6.7% / 53 / 76 / 2 | 11.3% / 58 / 70 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 38 / 1 |
| Compact bound indices | 5.0% / 51 / 76 / 2 | 11.3% / 58 / 70 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 38 / 1 |
| Atlas next best | 4.3% / 51 / 76 / 2 | 11.3% / 58 / 70 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 38 / 1 |

## Exact with proposed Core IDs

| Layout | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Previous tail best | 24.0% / 75 / 111 / 3 | 2.0% / 37 / 58 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Combined layouts | 18.3% / 71 / 109 / 3 | 2.0% / 34 / 55 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Modern text | 17.7% / 69 / 105 / 3 | 2.0% / 33 / 53 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 20 / 35 / 1 |
| Mixed contexts ≤32 KiB | 17.0% / 68 / 103 / 3 | 0.0% / 33 / 51 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 20 / 33 / 1 |
| Mixed contexts ≤128 KiB | 16.7% / 64 / 99 / 2 | 0.0% / 33 / 48 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 18 / 30 / 1 |
| Static word list ≤128 KiB | 16.7% / 62 / 95 / 2 | 0.0% / 33 / 48 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 30 / 1 |
| Wider static word list ≤128 KiB | 16.7% / 61 / 93 / 2 | 0.0% / 33 / 44 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 18 / 26 / 1 |
| Terminal sparse contexts | 16.7% / 63 / 99 / 2 | 0.0% / 33 / 50 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 31 / 1 |
| Terminal sparse word list | 16.7% / 64 / 99 / 2 | 0.0% / 33 / 51 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 19 / 32 / 1 |
| Terminal mixed contexts | 16.0% / 63 / 98 / 2 | 0.0% / 31 / 47 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 29 / 1 |
| Terminal 384-word list | 16.3% / 61 / 94 / 2 | 0.0% / 31 / 47 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 28 / 1 |
| Terminal text | 16.3% / 61 / 92 / 2 | 0.0% / 32 / 43 / 1 | 3.3% / 46 / 64 / 2 | 0.0% / 17 / 25 / 1 |
| Queue signed gaps | 16.3% / 61 / 92 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 9 / 10 / 1 | 0.0% / 17 / 25 / 1 |
| Queue runs | 16.3% / 61 / 92 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Queue shortest form | 16.3% / 61 / 92 / 2 | 0.0% / 32 / 43 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Relative ID pair | 16.3% / 61 / 92 / 2 | 0.0% / 30 / 42 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |
| Atlas next best | 16.3% / 61 / 92 / 2 | 0.0% / 30 / 42 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 17 / 25 / 1 |

## Exact with current fields

| Layout | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Previous tail best | 38.7% / 77 / 126 / 3 | 46.7% / 65 / 87 / 2 | 59.7% / 357 / 502 / 10 | 0.0% / 35 / 51 / 1 |
| Combined layouts | 29.7% / 74 / 124 / 3 | 11.7% / 61 / 82 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 34 / 50 / 1 |
| Modern text | 29.7% / 73 / 120 / 3 | 11.7% / 60 / 80 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 48 / 1 |
| Mixed contexts ≤32 KiB | 29.0% / 72 / 118 / 3 | 11.7% / 60 / 78 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 46 / 1 |
| Mixed contexts ≤128 KiB | 28.7% / 71 / 114 / 3 | 11.7% / 59 / 75 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 43 / 1 |
| Static word list ≤128 KiB | 28.7% / 72 / 110 / 3 | 11.7% / 59 / 75 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 32 / 43 / 1 |
| Wider static word list ≤128 KiB | 28.0% / 72 / 108 / 3 | 11.3% / 60 / 71 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 39 / 1 |
| Terminal sparse contexts | 28.7% / 71 / 113 / 3 | 11.7% / 60 / 76 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 32 / 45 / 1 |
| Terminal sparse word list | 28.3% / 72 / 114 / 3 | 11.7% / 60 / 78 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 33 / 46 / 1 |
| Terminal mixed contexts | 27.3% / 71 / 112 / 3 | 11.7% / 58 / 74 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 42 / 1 |
| Terminal 384-word list | 27.0% / 71 / 109 / 3 | 11.7% / 58 / 73 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 31 / 42 / 1 |
| Terminal text | 27.0% / 70 / 106 / 3 | 11.3% / 58 / 70 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 38 / 1 |
| Atlas next best | 27.0% / 70 / 106 / 3 | 11.3% / 58 / 70 / 2 | 59.7% / 341 / 479 / 10 | 0.0% / 30 / 38 / 1 |

## Final layout choice

The final profiles use the 1,792-word model at the end of each record. It reduces the maximum and packet misses across the primary Observation and Task comparisons. In the exact proposed-ID Observation ablation, the large character-only model fits one additional record and raises p95 and max. The final bounded profiles also compact the original bound indices and test proposed orientation rounding when containment permits. Queue and relative ID experiments apply to the proposed integer IDs. ID pairs occur in Task and Observation.

## Independent text evaluation and embedded costs

The 156 held-out strings contain 86 descriptions and 70 reasons. The ratio includes each field’s length, EOS when applicable, and final padding. Generated text repeats eight descriptions and six reasons. The generated ratios describe this corpus, while held-out text measures a broader sample of language. Each full-record table measures the real layout with its own padding.

The MASC model uses 390 contemporary English written and spoken files from the American National Corpus Project, under CC BY 3.0 US. The pinned archive SHA-256 is 0c3f1fd3314ee5ec09830d6f6b217c19a6899d1cabd22c42264578c3348b2d01. The trainer sorts files, normalizes whitespace and fits counts and vocabulary exclusively from the 2,908,696 resulting bytes. The generator strings and held-out set did not train any text model. Candidate comparison used the unchanged generated records and measured the held-out set as a check.

The modern order 1–2 baseline changes the source corpus. Mixed rows use the longest available suffix with lower-order smoothing and a compact lowercase alphabet. Four conditional tables encode exact case. A digit token distinguishes runs of digits and codes the original digit uniformly. A literal token preserves other bytes, including Unicode. The word variants code frequent lowercase whole words using a static rank distribution. The sparse trials use frequent predictions and explicit backoff to reach order five within 128 KiB. Their extra backoff cost raised the measured tails, so the final layout uses the wider dense word model.

Terminal text moves the optional free text after all other fields. It uses the record boundary and arithmetic EOS, eliminating the field length and intermediate byte padding. It preserves complete strings and leaves one final byte pad. Per-record source decoding uses the exact same static model for every record with its tag.

C flash estimates count packed, read-only data for one model. 32 KiB fits either order 1–2 model or the small mixed model. 128 KiB fits every individual listed model. The final text table leaves 7,489 B before other codec data. The new bound table adds at most 24 B. Counts include uint16 context keys and thresholds with implicit endpoints, case thresholds, vocabulary bytes, offsets, rank thresholds and an encoder word index. Sparse tables use uint32 keys, uint16 offsets, one-byte row sizes and byte pairs. These are text-table budgets, with the remaining number and record layout tables separate.

A streaming C port can keep arithmetic, history, bit cursor and counters in roughly 32–64 B of RAM plus up to 18 B lookahead for word matching, excluding caller input/output and stack. Terminal text permits direct bit output. Length-framed range coding needs a sizing pass or an encoded-field buffer. Flash tables can be read in place.

The older arithmetic coder takes two multiply/divides per coded interval and one additional divide on decode. Mixed models use shifts for 4,096-way intervals and add one case, digit or literal interval where needed. Decode uses up to six CDF comparisons for a character symbol and up to eleven for a 1,792-word rank. Dense context lookup uses up to two binary searches over at most 1,260 keys. Sparse contexts can add up to four lookups and range transitions before the base row. The word encoder scans up to 18 bytes, with a binary lookup at word starts. These estimates describe operations and memory layout. MCU timing and stack usage were unmeasured.

| Model | C static B | Held-out / UTF-8 | Held-out p95 B | Held-out max B | Generated / UTF-8 | Generated max B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Raw with length | 0 | 102.5% | 116 | 134 | 103.6% | 93 |
| Six-bit packed | 63 | 81.6% | 89 | 103 | 79.8% | 71 |
| 127 Alice fragments | 617 | 68.8% | 69 | 92 | 67.3% | 64 |
| Alice order 1–2 | 25,088 | 55.7% | 51 | 66 | 56.7% | 46 |
| MASC order 1–2 | 25,088 | 52.7% | 49 | 61 | 53.1% | 42 |
| MASC mixed order 1–3, small | 30,995 | 50.0% | 47 | 58 | 50.8% | 40 |
| MASC mixed order 1–3, large | 128,995 | 47.0% | 43 | 54 | 47.2% | 36 |
| MASC mixed + 384 words | 127,571 | 46.7% | 43 | 52 | 46.6% | 32 |
| MASC mixed + 1,792 words | 123,583 | 46.3% | 40 | 51 | 43.9% | 30 |
| MASC sparse backoff order 1–5 | 131,066 | 52.0% | 46 | 58 | 52.3% | 37 |
| MASC sparse backoff + 384 words | 131,070 | 52.6% | 46 | 58 | 53.4% | 37 |

## Proposed Core IDs and queue sensitivity

Q211 remains an owner proposal. The test adapter allocates one run-scoped sequential uint32 across Assets, Tasks, Objects and threads in first-seen order. The bytes decode into those integers without a mapping. Restoring original strings is an evaluator-only step used to check the current Protocol. Later runs and disconnected originators would require a design for identity and ownership.

Each queue keeps its exact order. Signed gaps use the previous entry plus a coded offset centered on +1. Runs give a starting ID and the number of following consecutive IDs. The shortest-form layout adds a two-bit choice among absolute values, gaps, runs and offsets from the minimum ID. Task and Observation ID pairs encode their second ID relative to their first when cheaper. Both mechanisms reset at every record.

The generator creates distinct IDs per queue and walks each queue in order during proposed-ID allocation. That makes the as-issued IDs consecutive by construction. The table holds record shapes and order fixed as workload inputs and changes only the numeric ID allocation to stress this advantage. The interleaved scenario uses four-step spacing with reversed numeric ordering. The dispersed scenario permutes IDs within 20 bits. The late scenario adds 2²⁸ to the IDs and demonstrates five-byte absolute values.

| Issuance scenario | Encoding | Share over / p95 / max / packets |
| --- | ---: | ---: |
| as issued | Combined layouts | 3.3% / 46 / 64 / 2 |
| as issued | Queue signed gaps | 0.0% / 9 / 10 / 1 |
| as issued | Queue runs | 0.0% / 8 / 8 / 1 |
| as issued | Queue shortest form | 0.0% / 8 / 8 / 1 |
| 4-way interleaved, reversed | Combined layouts | 3.3% / 46 / 64 / 2 |
| 4-way interleaved, reversed | Queue signed gaps | 0.0% / 24 / 32 / 1 |
| 4-way interleaved, reversed | Queue runs | 4.0% / 49 / 68 / 2 |
| 4-way interleaved, reversed | Queue shortest form | 0.0% / 24 / 32 / 1 |
| 20-bit dispersed | Combined layouts | 7.0% / 68 / 95 / 2 |
| 20-bit dispersed | Queue signed gaps | 10.7% / 108 / 153 / 3 |
| 20-bit dispersed | Queue runs | 7.7% / 71 / 99 / 2 |
| 20-bit dispersed | Queue shortest form | 7.0% / 62 / 84 / 2 |
| late contiguous | Combined layouts | 10.7% / 112 / 157 / 4 |
| late contiguous | Queue signed gaps | 0.0% / 15 / 16 / 1 |
| late contiguous | Queue runs | 0.0% / 14 / 14 / 1 |
| late contiguous | Queue shortest form | 0.0% / 14 / 14 / 1 |

## Every record still over 51 B in the strongest configuration

5 records exceed one packet in Atlas next best bounded with proposed Core IDs, including the hand-written fixtures. They all contain the same 91-byte description. The table gives measured wire components in bits. Header, timestamp, flags, confidence and final padding account for the rest.

“group of four people moving south across the field towards the old quarry road, one limping”

The area rows each carry four vertices. The observer-based rows carry a position and multiple separate error-bounded readings. The bound table saves four bits for each common bound and leaves the decoded value unchanged. The compact-bound-only ablation also leaves an elongated point above 51 B. The extra orientation experiment brings that point under the threshold. The remaining records still need two packets with the tested stateless layouts.

With current fields, 30 UUIDv4 Task IDs and one UUIDv4 Asset ID already contain 3,782 unconstrained bits before list length or tags. That gives a 473 B lower bound for such arbitrary IDs. With proposed IDs, the heaviest bounded misses instead combine prose with geometry. The exact profiles additionally preserve full-precision numeric data, including computed polygons and orientations.

| Record | Corpus | Bytes | Packets | Fields | Main byte costs |
| --- | ---: | ---: | ---: | ---: | ---: |
| observation #60 | generated | 56 | 2 | area, 4 corners, confidence, thread ID | geometry 150 b, text 226 b from 91 UTF-8 B, IDs 8 b |
| observation #297 | generated | 56 | 2 | bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | geometry 144 b, text 226 b from 91 UTF-8 B, IDs 16 b |
| observation #38 | generated | 53 | 2 | area, 4 corners, Object ID, thread ID | geometry 126 b, text 226 b from 91 UTF-8 B, IDs 10 b |
| observation #169 | generated | 53 | 2 | bearing, circle, altitude, azimuth, elevation, confidence, Object ID | geometry 120 b, text 226 b from 91 UTF-8 B, IDs 8 b |
| observation #292 | generated | 53 | 2 | bearing, circle, altitude, azimuth, elevation, confidence, thread ID | geometry 120 b, text 226 b from 91 UTF-8 B, IDs 16 b |

## Precision and reproduction

Current fields exact preserves all field values and string code units. Proposed IDs exact preserves every value in the proposed integer-ID vocabulary. Bounded Observations preserve or grow every stated error by at most 20%. Position and scalar centre displacement is at most one-sixteenth of the decoded bound, or of the smaller ellipse axis. Earlier bounded rows preserve ellipse orientation. The final bounded experiment proposes a quarter-degree grid with at most 0.125° circular orientation displacement and checks containment on every record. Azimuth error is circular. Where quantization cannot meet the policy, the numerical layout preserves the original values.

For the orientation experiment, the aligned original ellipse fits into a scaled version of the larger ellipse. The leftover margin contains a disk whose radius is centre movement plus absolute angular change in radians times the larger original axis. That radius bounds the displacement of every input point during translation and rotation. The codec sends the exact orientation when that disk does not fit or the exact encoding is shorter.

The separately bounded area and confidence fields retain the combined profile’s 0.08 m maximum per-vertex shift and 0.005 maximum confidence change. Area rounding preserves corner order and tests for collisions. The policy gives a vertex-distance guarantee. All other fields stay exact, including time, altitude bands and Task Command parameters. The bounded precision policy remains experimental.

Largest observed bounded changes across generated cases and fixtures were 2.02082 m horizontal, 0.11709° ellipse orientation, 0.8 m altitude, 4 m range, 0.5° azimuth, 0.122322° elevation, 0.0681696 m per corner and 0.00496804 confidence. The largest bound growth factor was 1.19703×.

Each final layout uses a one-byte tag previously unassigned by the tail codec. The evaluator confirmed that the older tail decoder rejects all 20 final tags. Other experimental ablations use the next prototype decoder.

The frozen tail corpus and held-out text were copied byte-for-byte. Each main table uses 300 generated records per type and includes the one-byte codec tag and final padding. Hand-written fixtures are checked and included in the oversized-record inventory. The other nine generated types peak at 28 B across the four final layouts.

Run `npm ci` and `npm run eval` in this folder with Node 24 and zstd. The evaluator checks the original comparisons, previous standalone tail formats and new byte-only round trips. To regenerate modern text tables, download the pinned archive and run `python3 build-modern-model.py PATH_TO_ARCHIVE`. The bound tables use only numeric bounds from the separate Observation seed 9000 and are recomputed and checked during eval.

525,950 round trips, 1,271 targeted edge checks and 0 failures.

[ANC MASC 500K source and license](https://anc.org/data/masc/) · [Pinned MASC archive](https://github.com/nancyide/anc-website/releases/download/datasets-2026-09-25/masc_500k_texts.zip) · [Held-out strings](held-out.txt) · [Original Alice model source](https://raw.githubusercontent.com/GITenberg/Alice-s-Adventures-in-Wonderland_11/7f18748e114b994d5d9454d5793581bc0b9cf9d7/11-0.txt)

The HTML report also lists oversized records for the other three final configurations.

[Full HTML report](report.html)

## Previous Fieldlink tail study

Each cell gives the share over 51 B / p95 bytes / maximum bytes / packets for that maximum. Each type has 300 generated records. The p95 is the 285th smallest value. Packet counts are ceil(record bytes / 51), including the codec header and final padding.

| Method | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Atlas exact | 56.0% / 122 / 188 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas domain exact | 44.0% / 106 / 172 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas bounded + field extras | 22.3% / 83 / 141 / 3 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Text packed | 17.7% / 75 / 120 / 3 | 48.7% / 67 / 108 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 41 / 72 / 2 |
| Text range | 12.0% / 62 / 95 / 2 | 46.7% / 65 / 87 / 2 | 59.7% / 357 / 502 / 10 | 0.0% / 35 / 51 / 1 |
| Text fragments | 15.0% / 71 / 112 / 3 | 48.7% / 66 / 94 / 2 | 59.7% / 357 / 502 / 10 | 4.7% / 38 / 58 / 2 |
| Proposed Core ID 16 | 20.3% / 69 / 124 / 3 | 4.0% / 43 / 96 / 2 | 3.3% / 46 / 64 / 2 | 4.7% / 35 / 74 / 2 |
| Proposed Core ID 24 | 21.0% / 70 / 125 / 3 | 4.0% / 45 / 98 / 2 | 7.0% / 68 / 95 / 2 | 4.7% / 36 / 75 / 2 |
| Proposed Core ID 32 | 21.0% / 71 / 126 / 3 | 4.0% / 47 / 100 / 2 | 9.7% / 90 / 126 / 3 | 4.7% / 37 / 76 / 2 |
| Proposed Core ID varint | 20.0% / 69 / 124 / 3 | 4.0% / 43 / 96 / 2 | 3.3% / 46 / 64 / 2 | 4.7% / 35 / 74 / 2 |
| Proposed reason codes | 22.3% / 83 / 141 / 3 | 47.3% / 69 / 125 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 47 / 89 / 2 |
| Atlas tail best exact (current fields) | 38.7% / 77 / 126 / 3 | 46.7% / 65 / 87 / 2 | 59.7% / 357 / 502 / 10 | 0.0% / 35 / 51 / 1 |
| Atlas tail best exact (proposed Core IDs) | 24.0% / 75 / 111 / 3 | 2.0% / 37 / 58 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Tail exact (proposed IDs + codes) | 24.0% / 75 / 111 / 3 | 2.0% / 37 / 59 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Atlas tail best bounded (current fields) | 12.0% / 62 / 95 / 2 | 46.7% / 65 / 87 / 2 | 59.7% / 357 / 502 / 10 | 0.0% / 35 / 51 / 1 |
| Atlas tail best bounded (proposed Core IDs) | 5.3% / 52 / 77 / 2 | 2.0% / 37 / 58 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |
| Tail bounded (proposed IDs + codes) | 5.3% / 52 / 77 / 2 | 2.0% / 37 / 59 / 2 | 3.3% / 46 / 64 / 2 | 0.0% / 21 / 37 / 1 |

## Interpreting the tail

Text and ID width change different records. Range coding wins among the three text methods on both text sets and the generated record tails. Sequential varint has the fewest over-budget records among the four ID widths in this run. Proposed reason codes add no one-packet fits once text and IDs are compressed and increase the maximum Task from 58 to 59 B. The two tail-best profiles with proposed Core IDs therefore keep reasons as free text. It ties 16-bit IDs on the largest Task queue. The bounded current-fields row is also the standalone range-text ablation. The other single-change rows use the previous bounded layout.

The exact current-fields row is the option that preserves the Protocol record as produced today. Both current-fields rows preserve the original IDs and all text. The bounded rows assume the owner would approve the previously studied precision policy at the point of measurement. Its numerical limits are given below. All Task and Command numbers are exact.

Earlier medians and shared-ID comparators appear later. The 8-bit aliases require prior mappings. Every new layout decodes from its own bytes, selects itself with a one-byte tag, and uses no mapping or previous record. Packet counts measure payload capacity only.

| Method | Cancel | Command | Position | Battery | Camera |
| --- | ---: | ---: | ---: | ---: | ---: |
| Atlas exact | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas domain exact | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas bounded + field extras | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Text packed | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Text range | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Text fragments | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Proposed Core ID 16 | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Proposed Core ID 24 | 0.0% / 4 / 4 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Proposed Core ID 32 | 0.0% / 5 / 5 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Proposed Core ID varint | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Proposed reason codes | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas tail best exact (current fields) | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas tail best exact (proposed Core IDs) | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Tail exact (proposed IDs + codes) | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas tail best bounded (current fields) | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas tail best bounded (proposed Core IDs) | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Tail bounded (proposed IDs + codes) | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |

| Method | Contact | Registration | Asset description | Setting |
| --- | ---: | ---: | ---: | ---: |
| Atlas exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas domain exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded + field extras | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Text packed | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Text range | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Text fragments | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Proposed Core ID 16 | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Proposed Core ID 24 | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Proposed Core ID 32 | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Proposed Core ID varint | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Proposed reason codes | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas tail best exact (current fields) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas tail best exact (proposed Core IDs) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Tail exact (proposed IDs + codes) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas tail best bounded (current fields) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas tail best bounded (proposed Core IDs) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Tail bounded (proposed IDs + codes) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |

## Independent text measurements

The 156 unique, hand-written held-out strings were frozen before model construction. They include 86 descriptions and 70 failure reasons. The generator column weights occurrences of the eight possible descriptions and six possible reasons. The two sets are measured separately. Each string is one standalone field with its length or end marker and final byte padding. Wire / UTF-8 is total encoded bytes divided by raw UTF-8 content bytes. A full record can share the last byte with the next field.

Packed uses six bits for each ASCII letter, digit and space, with an escaped literal byte otherwise. The fixed arithmetic coder uses the previous two case-folded character groups for its 96 most frequent contexts and one previous group elsewhere. A 16-bit arithmetic interval encodes printable ASCII, a literal-byte escape, and end of string. Fragments uses 127 entries learned by byte-pair merging, greedy longest-match tokens, and a literal-byte escape. All three preserve Unicode, the byte order mark, and isolated UTF-16 surrogates.

Training used only the English narrative between the Gutenberg delimiters in book 11, with whitespace collapsed. The arithmetic counts and fragment table are checked in. To regenerate the constants, download the pinned text and run python3 build-model.py PATH_TO_TEXT. The script verifies the input SHA-256. Neither evaluation set is a model input. The older zstd comparator still uses its original seeded training procedure.

[Held-out strings](held-out.txt) · [Pinned training text](https://raw.githubusercontent.com/GITenberg/Alice-s-Adventures-in-Wonderland_11/7f18748e114b994d5d9454d5793581bc0b9cf9d7/11-0.txt)

| Set | Field | Encoding | N | UTF-8 B | Wire B | Wire / UTF-8 | Over 51 B | p95 B | Max B | Max packets | Code hits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| generator | all | raw | 217 | 6960 | 7212 | 103.6% | 16.1% | 93 | 93 | 2 |  |
| generator | all | packed | 217 | 6960 | 5551 | 79.8% | 16.1% | 71 | 71 | 2 |  |
| generator | all | range | 217 | 6960 | 3943 | 56.7% | 0.0% | 46 | 46 | 1 |  |
| generator | all | fragments | 217 | 6960 | 4687 | 67.3% | 6.9% | 64 | 64 | 2 |  |
| generator | description | raw | 88 | 3341 | 3444 | 103.1% | 17.0% | 93 | 93 | 2 |  |
| generator | description | packed | 88 | 3341 | 2645 | 79.2% | 17.0% | 71 | 71 | 2 |  |
| generator | description | range | 88 | 3341 | 1801 | 53.9% | 0.0% | 46 | 46 | 1 |  |
| generator | description | fragments | 88 | 3341 | 2235 | 66.9% | 17.0% | 64 | 64 | 2 |  |
| generator | reason | raw | 129 | 3619 | 3768 | 104.1% | 15.5% | 71 | 71 | 2 |  |
| generator | reason | packed | 129 | 3619 | 2906 | 80.3% | 15.5% | 55 | 55 | 2 |  |
| generator | reason | range | 129 | 3619 | 2142 | 59.2% | 0.0% | 33 | 33 | 1 |  |
| generator | reason | fragments | 129 | 3619 | 2452 | 67.8% | 0.0% | 41 | 41 | 1 |  |
| generator | reason | codes+raw | 129 | 3619 | 2858 | 79.0% | 15.5% | 71 | 71 | 2 | 41/129 |
| generator | reason | codes+range | 129 | 3619 | 1682 | 46.5% | 0.0% | 34 | 34 | 1 | 41/129 |
| held-out | all | raw | 156 | 6819 | 6988 | 102.5% | 21.2% | 116 | 134 | 3 |  |
| held-out | all | packed | 156 | 6819 | 5563 | 81.6% | 8.3% | 89 | 103 | 3 |  |
| held-out | all | range | 156 | 6819 | 3799 | 55.7% | 4.5% | 51 | 66 | 2 |  |
| held-out | all | fragments | 156 | 6819 | 4693 | 68.8% | 7.1% | 69 | 92 | 2 |  |
| held-out | description | raw | 86 | 4148 | 4244 | 102.3% | 31.4% | 116 | 124 | 3 |  |
| held-out | description | packed | 86 | 4148 | 3373 | 81.3% | 11.6% | 89 | 96 | 2 |  |
| held-out | description | range | 86 | 4148 | 2280 | 55.0% | 4.7% | 51 | 61 | 2 |  |
| held-out | description | fragments | 86 | 4148 | 2836 | 68.4% | 9.3% | 69 | 82 | 2 |  |
| held-out | reason | raw | 70 | 2671 | 2744 | 102.7% | 8.6% | 54 | 134 | 3 |  |
| held-out | reason | packed | 70 | 2671 | 2190 | 82.0% | 4.3% | 43 | 103 | 3 |  |
| held-out | reason | range | 70 | 2671 | 1519 | 56.9% | 4.3% | 33 | 66 | 2 |  |
| held-out | reason | fragments | 70 | 2671 | 1857 | 69.5% | 4.3% | 39 | 92 | 2 |  |
| held-out | reason | codes+raw | 70 | 2671 | 2811 | 105.2% | 10.0% | 55 | 134 | 3 | 0/70 |
| held-out | reason | codes+range | 70 | 2671 | 1588 | 59.5% | 4.3% | 34 | 66 | 2 | 0/70 |

## Proposed Core-issued IDs (Q211)

Core issues one sequential, run-scoped unsigned ID for each distinct source identity, starting at zero. The same value is used wherever an identity recurs. IDs cover Tasks, Assets, Objects, and threads, including queue entries. The test adapter issued 3075 IDs in corpus order across hand-written and generated examples. The decoder returns integers. Only the validator adapter restores source spellings to check existing Protocol constraints.

16, 24 and 32 bits allow 65,536, 16,777,216 and 4,294,967,296 unique IDs per run. The tested unsigned LEB128 covers the same space as uint32, using one byte through 127, two through 16,383, three through 2,097,151, four through 268,435,455, then five. All four require unique allocation and prohibit wraparound within a run. Exhaustion must stop issuance in that namespace. Persisted and delayed records would need an unambiguous run identity before reuse. That envelope is outside the record budget.

Core ownership of thread IDs changes who can originate a thread while disconnected. The owner must decide how an observer obtains an ID, the maximum run population, and cross-run identity rules before treating these rows as a contract. Thread identity today is scoped to the maker and run. All 125 example thread labels are distinct. No maker is present in the record fixture. Sequential issuance reflects this corpus ordering. Later-run varints can exceed two bytes.

## Proposed failure reason codes

A four-bit category plus an optional exact detail string preserves the message. Code zero carries arbitrary text. For nonzero codes one bit marks whether detail follows. Fifteen canonical phrases are fixed in the prototype. Two use phrases from the pre-existing hand-written Task and state-report examples. The others were authored as candidate categories. No phrases came from fitting a model to the generator or held-out set.

The adapter recognizes a canonical phrase or its exact prefix at a word boundary, preserving all punctuation, case and suffix text. It does not infer an unreported cause or replace operator wording. The structured representation is checked before the original string is reconstructed for the current validator. Generated reasons repeat two matched phrases. None of the 70 independent reasons begins with a canonical phrase. The owner would need to decide whether Assets originate these categories and who owns their meanings. The held-out result gives no evidence of savings for unrestricted prose.

## Embedded implementation estimates

Packed needs 63 bytes of alphabet ROM, or arithmetic character tests, and a bit accumulator. An encoder can use a 128-byte reverse lookup. The fragment table needs 617 bytes of ROM with 16-bit offsets and literal fragment data. An encoder can scan candidates and compare a few bytes for each match. Decoding is one lookup and a short copy per token.

The arithmetic model needs 25,088 bytes of ROM for 124 cumulative uint16 tables and a 784-byte context-index table. Encoding needs two integer multiply/divides per interval, renormalization, and deferred-bit output. Decoding adds one division and up to seven threshold comparisons per symbol. Literal escapes cost a second interval. A 32-bit intermediate covers the largest interval product. Arithmetic fields are length-prefixed, requiring a sizing pass or compressed-field buffer on encode.

In streaming C, packed, fragment and arithmetic state is on the order of tens of bytes, excluding input/output buffers and stack. All tables can stay in flash. Packed and fragment length prefixes require a byte count upfront. Conversion from host strings and whole-field TypeScript buffers are excluded. These are layout and operation estimates. Microcontroller cycles, stack high-water marks, and energy have not been measured.

## Precision, corpus and verification

The bounded layout rounds errors upward to at most 1.20 times the original. A shifted centre stays within 1/16 of the decoded radius, smaller ellipse axis, or scalar error, with containment checked per record. Area vertices move at most 0.08 m and confidence by at most 0.005. Area rounding does not guarantee polygon enclosure. All other fields retain the previous profile guarantees. General error-bounded centres have no additional fixed metre cap in this profile.

The prior generator chose the description independently of both detected kind and sensor. Some RF-only reports described hikers or boats. The same draw now pairs each existing visual phrase with its subject and a camera or human source. This relabels 81 of the 300 evaluated Observations. Seeds, text, numeric fields, IDs, shapes, lengths of queues, and record ordering are preserved. Enum widths preserve all earlier Atlas byte counts. A comparison with the original run confirmed identical sizes and pass/fail outcomes for all 157,000 earlier Atlas rows. String-based and trained comparators changed size in 6,833 other rows.

243,350 original-method round trips plus 54,950 standalone tail round trips, 1163 targeted checks, 0 failures. The proposed records are validated against their projected source and checked against the current Protocol after restoring its field types. The new formats are prototype-only.

## Earlier methods, full tail measurements

<details><summary>Standalone | Observation, Task, Task queue, Task state report</summary>

| Method | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| JSON (pretty) | 100.0% / 710 / 862 / 17 | 100.0% / 295 / 348 / 7 | 100.0% / 996 / 1392 / 28 | 100.0% / 121 / 160 / 4 |
| JSON (minified) | 100.0% / 469 / 575 / 12 | 100.0% / 247 / 300 / 6 | 100.0% / 879 / 1230 / 25 | 100.0% / 108 / 147 / 3 |
| gzip | 100.0% / 311 / 374 / 8 | 100.0% / 203 / 238 / 5 | 100.0% / 521 / 706 / 14 | 100.0% / 117 / 142 / 3 |
| deflate (raw) | 100.0% / 293 / 356 / 7 | 100.0% / 185 / 220 / 5 | 100.0% / 503 / 688 / 14 | 100.0% / 99 / 124 / 3 |
| brotli | 100.0% / 262 / 307 / 7 | 100.0% / 181 / 198 / 4 | 100.0% / 495 / 663 / 13 | 100.0% / 95 / 112 / 3 |
| zstd | 100.0% / 311 / 374 / 8 | 100.0% / 195 / 240 / 5 | 100.0% / 506 / 681 / 14 | 100.0% / 105 / 131 / 3 |
| deflate + dictionary | 100.0% / 191 / 265 / 6 | 100.0% / 123 / 154 / 4 | 87.0% / 479 / 660 / 13 | 23.7% / 69 / 101 / 2 |
| zstd + dictionary | 100.0% / 183 / 264 / 6 | 100.0% / 107 / 151 / 3 | 92.3% / 493 / 673 / 14 | 57.0% / 80 / 102 / 2 |
| CBOR | 100.0% / 414 / 505 / 10 | 100.0% / 204 / 257 / 6 | 100.0% / 854 / 1197 / 24 | 100.0% / 100 / 139 / 3 |
| MessagePack | 100.0% / 397 / 486 / 10 | 100.0% / 199 / 253 / 5 | 100.0% / 854 / 1196 / 24 | 100.0% / 97 / 137 / 3 |
| Protocol Buffers | 95.3% / 182 / 266 / 6 | 100.0% / 128 / 180 / 4 | 87.0% / 836 / 1178 / 24 | 27.7% / 72 / 111 / 3 |
| Atlas fixed (binary64) | 82.7% / 146 / 214 / 5 | 49.0% / 77 / 129 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas exact | 56.0% / 122 / 188 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas lossy ~1 cm | 34.3% / 112 / 159 / 4 | 14.0% / 65 / 116 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas lossy ~10 cm | 30.3% / 110 / 156 / 4 | 14.0% / 65 / 114 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas lossy ~1 m | 27.7% / 107 / 153 / 3 | 14.0% / 65 / 113 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas lossy ~10 m | 24.3% / 100 / 149 / 3 | 14.0% / 65 / 112 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas native units | 50.3% / 120 / 190 / 4 | 49.0% / 72 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas exact corners | 51.3% / 108 / 173 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas exact clock | 54.3% / 121 / 187 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas domain exact | 44.0% / 106 / 172 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas field precision | 23.7% / 84 / 142 / 3 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas stated error | 35.3% / 112 / 188 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas bounded exact extras | 30.0% / 106 / 172 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas bounded + field extras | 22.3% / 83 / 141 / 3 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas bounded position only | 43.7% / 112 / 188 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas bounded readings only | 46.3% / 119 / 188 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas field corners only | 45.0% / 99 / 158 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas confidence only | 51.7% / 121 / 185 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas adaptive exact | 44.0% / 106 / 172 / 4 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |
| Atlas adaptive bounded | 22.3% / 83 / 141 / 3 | 49.0% / 71 / 124 / 3 | 59.7% / 357 / 502 / 10 | 4.7% / 49 / 88 / 2 |

</details>

<details><summary>Standalone | Cancel, Command, Position, Battery, Camera</summary>

| Method | Cancel | Command | Position | Battery | Camera |
| --- | ---: | ---: | ---: | ---: | ---: |
| JSON (pretty) | 100.0% / 54 / 54 / 2 | 75.3% / 111 / 114 / 3 | 100.0% / 101 / 101 / 2 | 0.0% / 21 / 21 / 1 | 100.0% / 130 / 131 / 3 |
| JSON (minified) | 0.0% / 49 / 49 / 1 | 75.3% / 94 / 97 / 2 | 100.0% / 84 / 84 / 2 | 0.0% / 16 / 16 / 1 | 100.0% / 113 / 114 / 3 |
| gzip | 100.0% / 69 / 69 / 2 | 75.3% / 99 / 100 / 2 | 100.0% / 92 / 92 / 2 | 0.0% / 36 / 36 / 1 | 100.0% / 115 / 116 / 3 |
| deflate (raw) | 0.0% / 51 / 51 / 1 | 75.3% / 81 / 82 / 2 | 100.0% / 74 / 74 / 2 | 0.0% / 18 / 18 / 1 | 100.0% / 97 / 98 / 2 |
| brotli | 91.3% / 54 / 54 / 2 | 75.3% / 95 / 98 / 2 | 100.0% / 84 / 87 / 2 | 0.0% / 21 / 21 / 1 | 100.0% / 95 / 97 / 2 |
| zstd | 100.0% / 58 / 58 / 2 | 75.3% / 87 / 88 / 2 | 100.0% / 79 / 80 / 2 | 0.0% / 25 / 25 / 1 | 100.0% / 102 / 103 / 3 |
| deflate + dictionary | 0.0% / 42 / 42 / 1 | 0.0% / 45 / 48 / 1 | 0.0% / 45 / 47 / 1 | 0.0% / 9 / 9 / 1 | 38.7% / 66 / 68 / 2 |
| zstd + dictionary | 50.0% / 58 / 58 / 2 | 4.7% / 51 / 59 / 2 | 10.3% / 55 / 59 / 2 | 0.0% / 22 / 22 / 1 | 38.7% / 67 / 69 / 2 |
| CBOR | 0.0% / 48 / 48 / 1 | 75.3% / 65 / 65 / 2 | 100.0% / 75 / 75 / 2 | 0.0% / 20 / 20 / 1 | 100.0% / 67 / 67 / 2 |
| MessagePack | 0.0% / 46 / 46 / 1 | 46.7% / 63 / 63 / 2 | 100.0% / 73 / 73 / 2 | 0.0% / 18 / 18 / 1 | 97.3% / 65 / 65 / 2 |
| Protocol Buffers | 0.0% / 38 / 38 / 1 | 0.0% / 29 / 29 / 1 | 0.0% / 36 / 36 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 36 / 36 / 1 |
| Atlas fixed (binary64) | 0.0% / 18 / 18 / 1 | 0.0% / 26 / 26 / 1 | 0.0% / 33 / 33 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 33 / 33 / 1 |
| Atlas exact | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas lossy ~1 cm | 0.0% / 18 / 18 / 1 | 0.0% / 13 / 13 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 11 / 11 / 1 |
| Atlas lossy ~10 cm | 0.0% / 18 / 18 / 1 | 0.0% / 11 / 12 / 1 | 0.0% / 13 / 13 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 9 / 9 / 1 |
| Atlas lossy ~1 m | 0.0% / 18 / 18 / 1 | 0.0% / 10 / 10 / 1 | 0.0% / 12 / 12 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 7 / 7 / 1 |
| Atlas lossy ~10 m | 0.0% / 18 / 18 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 10 / 10 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 |
| Atlas native units | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 22 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas exact corners | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas exact clock | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas domain exact | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas field precision | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas stated error | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas bounded exact extras | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas bounded + field extras | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas bounded position only | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas bounded readings only | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas field corners only | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas confidence only | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas adaptive exact | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas adaptive bounded | 0.0% / 18 / 18 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 34 / 34 / 1 |

</details>

<details><summary>Standalone | Contact, Registration, Asset description, Setting</summary>

| Method | Contact | Registration | Asset description | Setting |
| --- | ---: | ---: | ---: | ---: |
| JSON (pretty) | 0.0% / 24 / 24 / 1 | 100.0% / 295 / 295 / 6 | 100.0% / 238 / 238 / 5 | 0.0% / 39 / 39 / 1 |
| JSON (minified) | 0.0% / 19 / 19 / 1 | 100.0% / 178 / 178 / 4 | 100.0% / 162 / 162 / 4 | 0.0% / 30 / 30 / 1 |
| gzip | 0.0% / 39 / 39 / 1 | 100.0% / 142 / 142 / 3 | 100.0% / 133 / 133 / 3 | 0.0% / 50 / 50 / 1 |
| deflate (raw) | 0.0% / 21 / 21 / 1 | 100.0% / 124 / 124 / 3 | 100.0% / 115 / 115 / 3 | 0.0% / 32 / 32 / 1 |
| brotli | 0.0% / 24 / 24 / 1 | 100.0% / 103 / 103 / 3 | 100.0% / 98 / 98 / 2 | 0.0% / 35 / 35 / 1 |
| zstd | 0.0% / 28 / 28 / 1 | 100.0% / 134 / 134 / 3 | 100.0% / 124 / 124 / 3 | 0.0% / 39 / 39 / 1 |
| deflate + dictionary | 0.0% / 7 / 7 / 1 | 0.0% / 30 / 30 / 1 | 0.0% / 30 / 30 / 1 | 0.0% / 7 / 7 / 1 |
| zstd + dictionary | 0.0% / 20 / 20 / 1 | 0.0% / 44 / 44 / 1 | 0.0% / 43 / 43 / 1 | 0.0% / 22 / 22 / 1 |
| CBOR | 0.0% / 14 / 14 / 1 | 100.0% / 146 / 146 / 3 | 100.0% / 131 / 131 / 3 | 0.0% / 21 / 21 / 1 |
| MessagePack | 0.0% / 12 / 12 / 1 | 100.0% / 142 / 142 / 3 | 100.0% / 129 / 129 / 3 | 0.0% / 19 / 19 / 1 |
| Protocol Buffers | 0.0% / 2 / 2 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 18 / 18 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas fixed (binary64) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~1 cm | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~10 cm | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~1 m | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~10 m | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas native units | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact corners | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact clock | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas domain exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas field precision | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas stated error | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded exact extras | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded + field extras | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded position only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded readings only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas field corners only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas confidence only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas adaptive exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas adaptive bounded | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |

</details>

<details><summary>Shared IDs | Observation, Task, Task queue, Task state report</summary>

| Method | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| JSON (pretty) | 100.0% / 680 / 825 / 17 | 100.0% / 221 / 274 / 6 | 59.7% / 194 / 266 / 6 | 27.7% / 84 / 123 / 3 |
| JSON (minified) | 100.0% / 462 / 538 / 11 | 100.0% / 173 / 226 / 5 | 9.3% / 77 / 104 / 3 | 27.7% / 71 / 110 / 3 |
| gzip | 100.0% / 299 / 349 / 7 | 100.0% / 154 / 191 / 4 | 34.0% / 85 / 97 / 2 | 49.3% / 87 / 111 / 3 |
| deflate (raw) | 100.0% / 281 / 331 / 7 | 100.0% / 136 / 173 / 4 | 9.7% / 67 / 79 / 2 | 27.7% / 69 / 93 / 2 |
| brotli | 100.0% / 242 / 279 / 6 | 100.0% / 135 / 150 / 3 | 10.0% / 71 / 81 / 2 | 27.7% / 69 / 76 / 2 |
| zstd | 100.0% / 297 / 348 / 7 | 100.0% / 144 / 180 / 4 | 10.7% / 71 / 84 / 2 | 27.7% / 71 / 96 / 2 |
| deflate + dictionary | 100.0% / 175 / 242 / 5 | 26.0% / 67 / 106 / 3 | 0.0% / 15 / 39 / 1 | 4.7% / 29 / 62 / 2 |
| zstd + dictionary | 100.0% / 166 / 230 / 5 | 33.7% / 65 / 101 / 2 | 0.0% / 28 / 46 / 1 | 4.7% / 44 / 72 / 2 |
| CBOR | 100.0% / 403 / 468 / 10 | 100.0% / 130 / 183 / 4 | 2.0% / 40 / 57 / 2 | 15.0% / 63 / 102 / 2 |
| MessagePack | 100.0% / 388 / 449 / 9 | 92.0% / 125 / 179 / 4 | 0.0% / 40 / 49 / 1 | 15.0% / 60 / 100 / 2 |
| Protocol Buffers | 92.3% / 175 / 230 / 5 | 7.0% / 54 / 106 / 3 | 0.0% / 23 / 32 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas fixed (binary64) | 78.0% / 140 / 199 / 4 | 4.0% / 47 / 99 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas exact | 39.3% / 114 / 173 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas lossy ~1 cm | 26.7% / 104 / 137 / 3 | 2.0% / 35 / 86 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas lossy ~10 cm | 26.0% / 98 / 133 / 3 | 2.0% / 35 / 84 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas lossy ~1 m | 24.0% / 92 / 130 / 3 | 2.0% / 35 / 83 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas lossy ~10 m | 21.0% / 85 / 126 / 3 | 2.0% / 35 / 82 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas native units | 38.0% / 113 / 175 / 4 | 4.0% / 42 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas exact corners | 35.0% / 100 / 158 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas exact clock | 38.3% / 113 / 172 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas domain exact | 33.7% / 99 / 157 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas field precision | 21.3% / 72 / 125 / 3 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas stated error | 32.7% / 112 / 173 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas bounded exact extras | 27.3% / 98 / 157 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas bounded + field extras | 20.0% / 69 / 123 / 3 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas bounded position only | 33.3% / 112 / 173 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas bounded readings only | 38.0% / 114 / 173 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas field corners only | 28.7% / 99 / 148 / 3 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas confidence only | 37.7% / 112 / 170 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas adaptive exact | 33.7% / 98 / 157 / 4 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |
| Atlas adaptive bounded | 20.0% / 69 / 123 / 3 | 4.0% / 41 / 94 / 2 | 0.0% / 27 / 37 / 1 | 4.7% / 34 / 73 / 2 |

</details>

<details><summary>Shared IDs | Cancel, Command, Position, Battery, Camera</summary>

| Method | Cancel | Command | Position | Battery | Camera |
| --- | ---: | ---: | ---: | ---: | ---: |
| JSON (pretty) | 0.0% / 17 / 17 / 1 | 75.3% / 111 / 114 / 3 | 100.0% / 101 / 101 / 2 | 0.0% / 21 / 21 / 1 | 100.0% / 130 / 131 / 3 |
| JSON (minified) | 0.0% / 12 / 12 / 1 | 75.3% / 94 / 97 / 2 | 100.0% / 84 / 84 / 2 | 0.0% / 16 / 16 / 1 | 100.0% / 113 / 114 / 3 |
| gzip | 0.0% / 32 / 32 / 1 | 75.3% / 99 / 100 / 2 | 100.0% / 92 / 92 / 2 | 0.0% / 36 / 36 / 1 | 100.0% / 115 / 116 / 3 |
| deflate (raw) | 0.0% / 14 / 14 / 1 | 75.3% / 81 / 82 / 2 | 100.0% / 74 / 74 / 2 | 0.0% / 18 / 18 / 1 | 100.0% / 97 / 98 / 2 |
| brotli | 0.0% / 17 / 17 / 1 | 75.3% / 95 / 98 / 2 | 100.0% / 84 / 87 / 2 | 0.0% / 21 / 21 / 1 | 100.0% / 95 / 97 / 2 |
| zstd | 0.0% / 21 / 21 / 1 | 75.3% / 87 / 88 / 2 | 100.0% / 79 / 80 / 2 | 0.0% / 25 / 25 / 1 | 100.0% / 102 / 103 / 3 |
| deflate + dictionary | 0.0% / 4 / 4 / 1 | 0.0% / 47 / 50 / 1 | 0.0% / 45 / 47 / 1 | 0.0% / 9 / 9 / 1 | 38.7% / 64 / 66 / 2 |
| zstd + dictionary | 0.0% / 18 / 18 / 1 | 1.3% / 47 / 59 / 2 | 16.0% / 56 / 60 / 2 | 0.0% / 22 / 22 / 1 | 38.7% / 65 / 67 / 2 |
| CBOR | 0.0% / 11 / 11 / 1 | 75.3% / 65 / 65 / 2 | 100.0% / 75 / 75 / 2 | 0.0% / 20 / 20 / 1 | 100.0% / 67 / 67 / 2 |
| MessagePack | 0.0% / 9 / 9 / 1 | 46.7% / 63 / 63 / 2 | 100.0% / 73 / 73 / 2 | 0.0% / 18 / 18 / 1 | 97.3% / 65 / 65 / 2 |
| Protocol Buffers | 0.0% / 0 / 0 / 0 | 0.0% / 29 / 29 / 1 | 0.0% / 36 / 36 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 36 / 36 / 1 |
| Atlas fixed (binary64) | 0.0% / 3 / 3 / 1 | 0.0% / 26 / 26 / 1 | 0.0% / 33 / 33 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 33 / 33 / 1 |
| Atlas exact | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas lossy ~1 cm | 0.0% / 3 / 3 / 1 | 0.0% / 13 / 13 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 11 / 11 / 1 |
| Atlas lossy ~10 cm | 0.0% / 3 / 3 / 1 | 0.0% / 11 / 12 / 1 | 0.0% / 13 / 13 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 9 / 9 / 1 |
| Atlas lossy ~1 m | 0.0% / 3 / 3 / 1 | 0.0% / 10 / 10 / 1 | 0.0% / 12 / 12 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 7 / 7 / 1 |
| Atlas lossy ~10 m | 0.0% / 3 / 3 / 1 | 0.0% / 9 / 9 / 1 | 0.0% / 10 / 10 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 |
| Atlas native units | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 22 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas exact corners | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas exact clock | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas domain exact | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas field precision | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas stated error | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas bounded exact extras | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas bounded + field extras | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 35 / 35 / 1 |
| Atlas bounded position only | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas bounded readings only | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas field corners only | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas confidence only | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas adaptive exact | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 34 / 34 / 1 |
| Atlas adaptive bounded | 0.0% / 3 / 3 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 15 / 15 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 34 / 34 / 1 |

</details>

<details><summary>Shared IDs | Contact, Registration, Asset description, Setting</summary>

| Method | Contact | Registration | Asset description | Setting |
| --- | ---: | ---: | ---: | ---: |
| JSON (pretty) | 0.0% / 24 / 24 / 1 | 100.0% / 295 / 295 / 6 | 100.0% / 238 / 238 / 5 | 0.0% / 39 / 39 / 1 |
| JSON (minified) | 0.0% / 19 / 19 / 1 | 100.0% / 178 / 178 / 4 | 100.0% / 162 / 162 / 4 | 0.0% / 30 / 30 / 1 |
| gzip | 0.0% / 39 / 39 / 1 | 100.0% / 142 / 142 / 3 | 100.0% / 133 / 133 / 3 | 0.0% / 50 / 50 / 1 |
| deflate (raw) | 0.0% / 21 / 21 / 1 | 100.0% / 124 / 124 / 3 | 100.0% / 115 / 115 / 3 | 0.0% / 32 / 32 / 1 |
| brotli | 0.0% / 24 / 24 / 1 | 100.0% / 103 / 103 / 3 | 100.0% / 98 / 98 / 2 | 0.0% / 35 / 35 / 1 |
| zstd | 0.0% / 28 / 28 / 1 | 100.0% / 134 / 134 / 3 | 100.0% / 124 / 124 / 3 | 0.0% / 39 / 39 / 1 |
| deflate + dictionary | 0.0% / 7 / 7 / 1 | 0.0% / 11 / 11 / 1 | 0.0% / 8 / 8 / 1 | 0.0% / 5 / 5 / 1 |
| zstd + dictionary | 0.0% / 20 / 20 / 1 | 0.0% / 25 / 25 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 18 / 18 / 1 |
| CBOR | 0.0% / 14 / 14 / 1 | 100.0% / 146 / 146 / 3 | 100.0% / 131 / 131 / 3 | 0.0% / 21 / 21 / 1 |
| MessagePack | 0.0% / 12 / 12 / 1 | 100.0% / 142 / 142 / 3 | 100.0% / 129 / 129 / 3 | 0.0% / 19 / 19 / 1 |
| Protocol Buffers | 0.0% / 2 / 2 / 1 | 0.0% / 20 / 20 / 1 | 0.0% / 18 / 18 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas fixed (binary64) | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~1 cm | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~10 cm | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~1 m | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas lossy ~10 m | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas native units | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact corners | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas exact clock | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas domain exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas field precision | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas stated error | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded exact extras | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded + field extras | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded position only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas bounded readings only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas field corners only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas confidence only | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas adaptive exact | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Atlas adaptive bounded | 0.0% / 2 / 2 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |

</details>

[Full HTML report](report.html)

## Earlier numerical experiments and median sizes

**Earlier bounded layout** (Atlas bounded + field extras) gives 33 B, 233/300 fit (77.7%) / 27 B, 240/300 fit (80.0%). **Atlas exact baseline** gives 55 B, 132/300 fit (44.0%) / 47 B, 182/300 fit (60.7%). **Best exact** gives 49 B, 168/300 fit (56.0%) / 39 B, 199/300 fit (66.3%).

Each pair reads **standalone / shared IDs**. Shared IDs are the existing evaluator’s optimistic 8-bit aliases. Standalone decoding uses only the record bytes and codec version. The 51 B cutoff counts the self-identifying header and final byte padding. Transport headers, retries, mapping setup and framing are outside these measurements.

## Measured encodings

| Method | Observation B | Fit in 51 B | Changed medians on other types, B | Tradeoff |
|---|---:|---:|---|---|
| Atlas exact | 55/47 | 44.0%/60.7% | same | Existing lossless reference. |
| Atlas lossy ~1 cm | 43/35 | 65.7%/73.3% | position 15/15, battery 3/3, camera 11/11, task 45/15, command 10/10 | Existing lossy reference. |
| Atlas native units | 52/42 | 49.7%/62.0% | position 15/15, battery 3/3, camera 9/9, command 19/19 | Keep. A choice bit selects a field-specific integer or the existing exact number encoding. |
| Atlas exact corners | 52/45 | 48.7%/65.0% | same | Keep. Local integer offsets or XOR against the first corner’s binary64 retain every original bit. |
| Atlas exact clock | 54/46 | 45.7%/61.7% | same | Keep. A compact epoch window saves exactly one byte for every generated timestamp. |
| Atlas domain exact | 49/39 | 56.0%/66.3% | position 15/15, battery 3/3, camera 9/9 | Best exact combination of native units, local corners and compact timestamps. |
| Atlas bounded position only | 47/41 | 56.3%/66.7% | same | Keep in combination. Use the point or observer’s horizontal error to select coordinate precision. |
| Atlas bounded readings only | 50/38 | 53.7%/62.0% | same | Keep in combination. Range, altitude, azimuth and elevation use their own errors. |
| Atlas stated error | 41/30 | 64.7%/67.3% | same | Both bounded changes together. No change to values lacking an associated error. |
| Atlas field corners only | 50/42 | 55.0%/71.3% | same | Keep as opt-in. A global millionth-degree grid caps vertex displacement and makes integer offsets available for computed polygons. |
| Atlas confidence only | 54/45 | 48.3%/62.3% | same | Optional. Round confidence to hundredths. Check both fit and median before accepting the loss. |
| Atlas field precision | 35/29 | 76.3%/78.7% | same | Alternative. Conservative fixed caps also apply to bounded quantities. Includes field corners and hundredth confidence. |
| Atlas bounded exact extras | 36/28 | 70.0%/72.7% | position 15/15, battery 3/3, camera 9/9 | Alternative when all unbounded quantities must survive exactly. |
| Atlas adaptive exact | 49/39 | 56.0%/66.3% | position 15/15, battery 3/3, camera 9/9 | Tied on Observation. Trying all existing exact layouts costs extra encoder work. |
| Atlas adaptive bounded | 33/27 | 77.7%/80.0% | position 15/15, battery 3/3, camera 9/9 | Rejected for the Observation target. Trying all compatible layouts gave the same median and packet fit as the single combined profile. |
| Atlas bounded + field extras | 33/27 | 77.7%/80.0% | position 15/15, battery 3/3, camera 9/9 | Smallest measured combination. Adds field corners and hundredth confidence to Atlas bounded exact extras. |

Other-record baseline medians (B) are position 19/19, battery 4/4, contact 2/2, camera 13/13, task 51/21, taskQueue 66/6, command 18/18, taskStateReport 18/3, cancel 18/3, registration 6/6, assetDescription 5/5, setting 2/2. Savings in different rows are measured against the same original records. Differences of medians do not add.

## Observation shape medians

| Shape | Atlas exact | Domain exact | Stated error only | Best combined |
|---|---:|---:|---:|---:|
| point | 50/42 | 49/39 | 31/22 | 29/20 |
| bearing | 55/43 | 48/36 | 42/28 | 41/26 |
| bearing-range | 58/48 | 49/40 | 42/31 | 41/28 |
| range | 44/40 | 37/33 | 29/28 | 27/24 |
| area | 82/79 | 60/60 | 82/79 | 34/29 |

## Accuracy and ownership

- **Lossless methods** preserve every field, including binary64 values created by computation. The compact timestamp uses a 40-bit millisecond offset from 2020-01-01 UTC and one selector bit. The full 49-bit timestamp is the escape outside that roughly 35-year window. The receiver clock is unused. New wire layouts use previously unassigned record-type slots, which the baseline decoder rejects. A compatibility check exercised all 34 new header bytes, across 240 hand-written payloads.
- **Bounded fields** use the reported radius, ellipse axes, or scalar error. A positive bound rounds upward in an 8-bit logarithmic format. Each decoded bound contains the original and is at most 1.20 times the input. Centre displacement is at most 1/16 of the decoded radius, smaller ellipse axis, or scalar bound (at most 7.5% of the corresponding original). Azimuth distance is circular. Unsupported bounds, zero errors and out-of-range scalar indices use exact values. No assumed sensor accuracy enters this tier.
- **Containment** is checked for every decoded bounded measurement. Keep ellipse orientation exactly. Before quantization both original axes fit within 15/16 of the decoded axes. The remaining 1/16 contains a disk with the maximum centre shift, so the shifted ellipse encloses the original in its local horizontal plane. Horizontal displacement is checked conservatively with 112,000 m per degree on both axes. The optional fixed caps also limit horizontal shifts to 0.08 m and scalar shifts to 0.05 m or degrees.
- **Fields without error metadata** have a separate policy. The field-extras variant moves each area vertex by at most 0.08 m, in its original order, and confidence by at most 0.005 in [0,1]. It sends the unrounded polygon if any two rounded corners coincide. Vertex rounding makes no promise to enclose the original polygon. Altitude bands, ellipse orientations, timestamps, text and identifiers remain exact. All new profiles preserve Commands and non-Observation records exactly. Native units add 1 B to the median Command because map clicks usually need full binary64 and the fallback has a selector bit. The combined profiles use the original Task and Command layouts to avoid this regression.
- **Proposed Protocol change** if a lossy tier becomes the authoritative representation of an already produced Observation. The validator accepts the reconstructed fields, but Core records what was reported. The owner must decide whether an Asset may originate a measurement at the proposed precision and what consumers can assume about it. The numerical caps for unbounded fields are experimental choices, not published sensor specifications.

## Proposed Protocol change estimates

These rows are counterfactual bit budgets against Atlas exact. They remove or resize the relevant spans per input, then repack the final byte. They are excluded from the codec and round-trip count. Each row requires the owner’s decision on identity, data loss or ownership.

| Method | Observation B | Fit in 51 B | Changed medians on other types, B | Tradeoff |
|---|---:|---:|---|---|
| 32-bit identifiers | 49/47 | 57.0%/60.7% | task 27/21, taskQueue 18/6, taskStateReport 6/3, cancel 6/3 | **Proposed Protocol change.** Replace UUIDs with 32-bit assigned identifiers, including those on Observations. Requires allocation and collision handling. UUID strings cannot be recovered statelessly. |
| 16-bit link Task handles | 55/47 | 44.0%/60.7% | task 37/21, taskQueue 24/6, taskStateReport 4/3, cancel 4/3 | **Proposed Protocol change.** Replace only Task IDs and queue entries. The gateway would own handle allocation, mapping, restart recovery, expiry and safe reuse. A mapped design needs external state. |
| Omit Asset ID on Fieldlink | 55/47 | 44.0%/60.7% | task 35/20, taskQueue 50/5 | **Proposed Protocol change.** Task and Task queue only. A gateway with an independently identified peer can supply the Asset ID. The ordinary Protocol payload alone cannot. No Asset ID occurs on an Observation. |
| Omit descriptions | 49/40 | 58.0%/81.3% | same | **Proposed Protocol change.** Drops optional free text and its presence bit. Loses field evidence. Reject. |
| Use receipt time | 48/41 | 53.3%/64.7% | same | **Proposed Protocol change.** Drops observedAt. Link delay, retries and a disconnected Asset change the apparent observation time. Reject. |

## Reproduction

Run `npm run eval` in this folder using Node 24, installed dependencies and zstd. The realism correction above preserves the seeds, text and geometry. Medians and fit shares use 300 generated records per type, with the upper middle sample as the median. The evaluator also checks 25 hand-written records. Another 308 targeted checks cover zeros, extreme bounds, ellipse aspect ratio, wraparound, protocol date limits, UTF-16, alias overflow and corner collisions. 243,350 round trips across 31 methods produced **0 failures**.  The HTML report includes p95, maximum and per-record results.

[Full report](report.html)
