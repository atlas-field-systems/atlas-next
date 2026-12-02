# Fieldlink codec experiments

**Best combined** (Atlas bounded + field extras) gives 33 B, 233/300 fit (77.7%) / 27 B, 240/300 fit (80.0%). **Atlas exact baseline** gives 55 B, 132/300 fit (44.0%) / 47 B, 182/300 fit (60.7%). **Best exact** gives 49 B, 168/300 fit (56.0%) / 39 B, 199/300 fit (66.3%).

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

Run `npm run eval` in this folder using Node 24, installed dependencies and zstd. The original corpus and seeds are unchanged. Medians and fit shares use 300 generated records per type, with the upper middle sample as the median. The evaluator also checks 25 hand-written records. Another 308 targeted checks cover zeros, extreme bounds, ellipse aspect ratio, wraparound, protocol date limits, UTF-16, alias overflow and corner collisions. 243,350 round trips across 31 methods produced **0 failures**. A comparison with the original evaluation found identical sizes and pass/fail results in all 133,450 baseline rows. The HTML report includes p95, maximum and per-record results.

[Full report](report.html)
