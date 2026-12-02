# Neural free-text compression for 51-byte Fieldlink packets

**SmolLM2-360M used 26.4% of held-out UTF-8 and reduced the oversized-record count from 44 to 15 of 4,995.** The fixed-point decoder reproduced the same probabilities and bytes in every tested implementation on this CPU.

## Model size curve

| Text model | Parameters | Model + tokenizer B | Held-out | Corpus | Encode ms/note | Decode ms/note | Peak RSS MiB | Determinism |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MASC, terminal | n/a | 282,518 | 44.0% | 41.7% | 0.05 | 0.04 | 112 | Integer tables |
| TinyStories, SP 512 | 260,032 | 308,457 | 51.2% | 49.9% | 5.79 | 6.88 | 38 | Integer, 3/3 matched |
| SmolLM2-135M, BPE | 134,515,008 | 137,596,952 | 28.8% | 28.5% | 168.23 | 178.27 | 188 | Integer, 3/3 matched |
| SmolLM2-360M, BPE | 361,821,120 | 365,468,696 | 26.4% | 27.2% | 332.75 | 329.06 | 409 | Integer, 3/3 matched |

Ratios include all field tags, token-count or end framing, arithmetic termination and byte padding. Each field starts from its model’s fixed prompt. Held-out has 156 notes (6,819 UTF-8 bytes). Corpus has all 477 present descriptions and reasons, including hand fixtures (20,508 bytes). Fields absent from a record have no text cost.

Times are mean end-to-end wall time per held-out note on one Intel Core i5-6500 inference thread. Peak RSS is the entire process across both groups. Timing includes tokenization, coding and string reconstruction, with weights and the public prompt already loaded. Other research jobs shared the machine. MASC runs in Node with the inherited tables loaded. Its JSON file is 282,518 B and its packed-table budget is 123,583 B. The earlier separately length-framed MASC measurement is 46.3%. The headline comparison gives both methods terminal framing.

## Bounded D312/D313 counter only, with D315 corners

| Records | Text | Over 51 B | p95 B | Max B | Packets at max | Total packets |
| --- | --- | --- | --- | --- | --- | --- |
| all | MASC | 44/4995 (0.88%) | 35 | 125 | 3 | 5042 |
| all | Neural | 15/4995 (0.30%) | 32 | 69 | 2 | 5010 |
| observation | MASC | 34/1256 (2.71%) | 45 | 125 | 3 | 1292 |
| observation | Neural | 12/1256 (0.96%) | 39 | 69 | 2 | 1268 |
| task | MASC | 5/362 (1.38%) | 36 | 88 | 2 | 367 |
| task | Neural | 2/362 (0.55%) | 31 | 60 | 2 | 364 |
| taskStateReport | MASC | 5/362 (1.38%) | 20 | 110 | 3 | 368 |
| taskStateReport | Neural | 1/362 (0.28%) | 15 | 65 | 2 | 363 |
| taskQueue | MASC | 0/302 (0.00%) | 8 | 8 | 1 | 302 |
| taskQueue | Neural | 0/302 (0.00%) | 8 | 8 | 1 | 302 |

One packet carries 51 payload bytes. Packet totals sum ceil(bytes / 51) per record, without a link-fragment header. All 4,995 fixtures contribute to the all-records rows. The only implicit record input is the existing Fieldlink maker identity. The largest observed displacement of an area corner was 7.15 cm. Corner order, collapse fallback, decoded Protocol validity, exact confidence, and D311/D314 error containment were checked.

## Description characters in one packet

| Observation shape | Median-size fixture | MASC median | Neural median | Neural range | Neural original-note median |
| --- | --- | --- | --- | --- | --- |
| point circle | observation #403 | 86 | 154 | 143 to 177 | ≥124 |
| point ellipse | observation #85 | 80 | 159 | 104 to 165 | ≥122 |
| bearing | observation #346 | 74 | 142 | 93 to 154 | ≥122 |
| bearing-range | observation #1220 | 69 | 112 | 87 to 137 | ≥72 |
| range | observation #534 | 78 | 124 | 109 to 130 | 116 |
| area | observation #827 | 61 | 118 | 67 to 127 | 118 |
| area on 5-decimal grid | observation #52 | 60 | 105 | 95 to 122 | 105 |
| area off grid | observation #952 | 59 | 110 | 86 to 121 | 110 |

Counts are Unicode code points in the last fitting prefix before the first miss. Each shape uses the inherited median-size generated fixture selected using empty, full-pair D315 MASC records. Both codecs measure counter-only packets on the same fixture and five longest descriptions from its sensor, with each note’s detected kind. When an original fits, continuing it with the next same-sensor notes, separated by one space, locates an actual boundary. The last column uses only original notes. ≥ marks a completely fitting probe. These are observed limits for these fields and notes. D317 leaves descriptions uncapped.

## What makes decoding portable

The wire model uses signed 8-bit matrix weights, per-row integer scales and signed 8-bit activation vectors for matrix products. Residuals and attention use bounded Q14 integers. RMS normalization uses integer square root. The frozen file stores rotary and exponential tables. Attention, SiLU, token-frequency normalization and the 32-bit arithmetic coder all use integer operations. There is no runtime exp, floating-point reduction, sampling or learned per-run state.

Portable decoding requires the same artifact hash, tokenizer vocabulary, prompt, reset rule and bit framing. Fixed-width products use sufficiently wide accumulators, with specified clipping and division toward zero in the forward pass. AVX2’s paired products have a maximum magnitude of 32,258, below the signed 16-bit limit. Other CPUs can run the scalar dot product. Distributing the frozen artifact avoids depending on platform-specific conversion math. The experiment exercised x86-64 only. A second CPU architecture remains untested.

All three models produced equal coded bits, decoded strings and full-distribution SHA-256 fingerprints across scalar C++, single-thread AVX2 and three-thread AVX2. The winning validation trace fingerprint is `f4a2f3c319936df429ab33075c08868c3b4887ba6ed8de007d8cbd66ebfdff36`. Checks include empty text, leading whitespace, BOM, combining characters, non-BMP Unicode, tokenizer control text, isolated UTF-16 surrogates and a TinyStories context reset.

Every note starts with BOS plus the selected fixed text. The shared initial prefix may be computed once. Attention resets to that same prefix at the 128-position boundary. One bit selects token arithmetic coding or literal bytes. A gamma-coded count terminates the field. The encoder checks tokenizer reversibility and chooses a literal UTF-8 field with surrogate escape support when needed or shorter. Counts can grow with the note.

## Float reproducibility and fixed-point cost

The same pretrained 360M weights evaluated in FP32 took 120 padded bytes across the 12 validation notes. Fixed-point inference took 125 B (+5 B, +4.2%). Both used the same frozen prompt, output-frequency quantizer and arithmetic coder. This cost estimate is limited to validation.

| FP32 perturbation | Changed logits | Largest absolute drift | Changed CDFs / compared | Changed CDF entries |
| --- | --- | --- | --- | --- |
| repeat | 0 | 0 | 0/37 | 0 |
| 3 threads | 1,707,239 | 4.1008e-05 | 30/37 | 1,312,930 |
| batch 2 | 44,413 | 1.525879e-05 | 1/37 | 47,189 |
| short sequence | 0 | 0 | 0/36 | 0 |

The probe used the fixed prompt and the first validation note. Each row compares next-token probabilities at the same causal positions. Batch 2 duplicates the sequence. Short sequence removes its last token. Coarse quantization still allowed changes to the integer arithmetic intervals.

## Reproduce

From this folder, run the following with Node 24, zstd, Python 3.12, uv and a C++20 compiler with OpenMP.

```sh
npm ci
npm run models
npm run eval
```

Setup downloads the pinned checkpoints into the ignored .models directory. It checks source and packed-file hashes. The three initializer texts and the twelve independently written validation notes are fixed. Only validation byte totals selected the prompt and winning model. There was no fine-tuning or downloaded training corpus. TinyStories uses a 512-piece SentencePiece tokenizer. Both SmolLM2 models use 49,152-entry byte BPE. Provenance, source file sizes and licenses are recorded for every download.

[Source URLs, licenses and SHA-256](model-sources.json) · [Frozen weights and SHA-256](frozen-models.json) · [Validation settings](selection.json)

Fresh results can be regenerated with `npm run eval:fresh`. Regular evaluation reruns all inherited checks and decodes all 4,995 neural records from their wire bytes, including 477 terminal text fields in a separate decoder process. It reuses research measurements only when model, inputs, research code and output hashes match. Missing model data produce an explicit incomplete status. This run passed 689,310 inherited round trips, 1,475 inherited edge checks and 4,995 additional whole-record checks, with zero failures.
