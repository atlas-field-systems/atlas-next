# Combined Fieldlink codec prototype

Atlas combined exact reaches 43 / 33 B and 63.3% / 68.7% fit in 51 B. Atlas combined bounded reaches 31 / 26 B and 78.0% / 80.3% fit in 51 B.

The Atlas exact baseline gives 55 / 47 B and 44.0% / 60.7% fit in 51 B.

## Original eval seed

Each pair shows standalone / shared IDs. Shared IDs use the existing optimistic per-record set of 8-bit aliases. Sizes count the layout header and byte padding. Transport headers, framing, retries and alias setup are outside the measurements.

The original generated set has 300 records per type. The median is the upper middle sample.

| Method | Observation median (B) | Fit in 51 B | Fit count |
| --- | --- | --- | --- |
| Atlas exact | 55 / 47 | 44.0% / 60.7% | 132/300 / 182/300 |
| Atlas exact v2 | 46 / 35 | 59.0% / 65.3% | 177/300 / 196/300 |
| Atlas domain exact | 49 / 39 | 56.0% / 66.3% | 168/300 / 199/300 |
| Atlas bounded + field extras | 33 / 27 | 77.7% / 80.0% | 233/300 / 240/300 |
| Atlas combined exact | 43 / 33 | 63.3% / 68.7% | 190/300 / 206/300 |
| Atlas combined bounded | 31 / 26 | 78.0% / 80.3% | 234/300 / 241/300 |
| Atlas combined exact (general rules) | 48 / 38 | 58.7% / 67.0% | 176/300 / 201/300 |
| Atlas combined bounded (general rules) | 32 / 26 | 77.7% / 80.0% | 233/300 / 240/300 |

## Observation shape medians (B)

Each shape uses its own records from the original generated set.

| Shape | Baseline | Sol v2 | Astra exact | Astra bounded | Combined exact | Combined bounded | General exact | General bounded |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| point | 50 / 42 | 44 / 35 | 49 / 39 | 29 / 20 | 44 / 34 | 27 / 19 | 48 / 38 | 28 / 19 |
| bearing | 55 / 43 | 43 / 31 | 48 / 36 | 41 / 26 | 43 / 30 | 39 / 25 | 46 / 35 | 39 / 25 |
| bearing-range | 58 / 48 | 43 / 32 | 49 / 40 | 41 / 28 | 42 / 32 | 40 / 27 | 48 / 39 | 40 / 28 |
| range | 44 / 40 | 32 / 28 | 37 / 33 | 27 / 24 | 31 / 28 | 27 / 23 | 36 / 33 | 27 / 24 |
| area | 82 / 79 | 66 / 61 | 60 / 60 | 34 / 29 | 59 / 58 | 33 / 28 | 60 / 59 | 33 / 29 |

## Other record medians that change (B)

These medians use the same original generated set. Both combined profiles are lossless for these records.

| Record | Baseline | Sol v2 | Astra exact | Astra bounded | Combined exact | Combined bounded | General exact | General bounded |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| position | 19 / 19 | 15 / 15 | 15 / 15 | 15 / 15 | 14 / 14 | 14 / 14 | 15 / 15 | 15 / 15 |
| battery | 4 / 4 | 3 / 3 | 3 / 3 | 3 / 3 | 3 / 3 | 3 / 3 | 3 / 3 | 3 / 3 |
| camera | 13 / 13 | 9 / 9 | 9 / 9 | 9 / 9 | 8 / 8 | 8 / 8 | 9 / 9 | 9 / 9 |
| task | 51 / 21 | 49 / 21 | 51 / 21 | 51 / 21 | 48 / 19 | 48 / 19 | 50 / 21 | 50 / 21 |
| taskQueue | 66 / 6 | 63 / 6 | 66 / 6 | 66 / 6 | 63 / 6 | 63 / 6 | 63 / 6 | 63 / 6 |
| command | 18 / 18 | 18 / 18 | 18 / 18 | 18 / 18 | 17 / 17 | 17 / 17 | 18 / 18 | 18 / 18 |
| taskStateReport | 18 / 3 | 17 / 3 | 18 / 3 | 18 / 3 | 17 / 3 | 17 / 3 | 17 / 3 | 17 / 3 |
| cancel | 18 / 3 | 17 / 3 | 18 / 3 | 18 / 3 | 17 / 3 | 17 / 3 | 17 / 3 | 17 / 3 |
| registration | 6 / 6 | 6 / 6 | 6 / 6 | 6 / 6 | 5 / 5 | 5 / 5 | 6 / 6 | 6 / 6 |

## Additional unseen seeds

Each of the four independent draws uses 300 generated records per type. The generator and its distributions are shared across draws, so this measures stability across seeds.

Base seeds are 21000, 31000, 41000, 51000. Each record type adds its zero-based schema index to the base seed.

| Method | Observation median range (B) | Observation 51 B fit range |
| --- | --- | --- |
| Atlas exact | 54 to 58 / 47 to 48 | 39.0% to 43.7% / 54.3% to 57.0% |
| Atlas exact v2 | 45 to 48 / 37 to 38 | 55.0% to 60.0% / 61.3% to 64.7% |
| Atlas domain exact | 48 to 50 / 38 to 41 | 50.7% to 57.3% / 62.3% to 65.7% |
| Atlas bounded + field extras | 33 to 34 / 27 | 70.7% to 75.7% / 74.7% to 80.0% |
| Atlas combined exact | 42 to 45 / 33 to 35 | 58.7% to 63.7% / 65.3% to 70.0% |
| Atlas combined bounded | 32 to 33 / 26 | 71.0% to 76.0% / 75.0% to 80.0% |
| Atlas combined exact (general rules) | 47 to 49 / 38 to 40 | 53.7% to 57.7% / 62.7% to 66.0% |
| Atlas combined bounded (general rules) | 32 to 33 / 26 | 71.0% to 76.0% / 75.3% to 80.0% |

## Hand-written results

The 25 examples include six Observations. The full report gives sizes for every example.

| Method | Observation median (B) | Observations in 51 B | All 25 median (B) | All 25 in 51 B | All 25 total (B) |
| --- | --- | --- | --- | --- | --- |
| Atlas exact | 47 / 46 | 4/6 / 4/6 | 18 / 16 | 19/25 / 23/25 | 806 / 588 |
| Atlas exact v2 | 43 / 35 | 4/6 / 4/6 | 17 / 12 | 20/25 / 23/25 | 728 / 522 |
| Atlas domain exact | 47 / 39 | 4/6 / 4/6 | 18 / 15 | 19/25 / 23/25 | 752 / 534 |
| Atlas bounded + field extras | 30 / 30 | 4/6 / 4/6 | 18 / 15 | 19/25 / 23/25 | 700 / 482 |
| Atlas combined exact | 43 / 35 | 4/6 / 4/6 | 17 / 12 | 20/25 / 23/25 | 713 / 507 |
| Atlas combined bounded | 29 / 29 | 4/6 / 4/6 | 17 / 14 | 20/25 / 23/25 | 677 / 470 |
| Atlas combined exact (general rules) | 46 / 38 | 4/6 / 4/6 | 17 / 14 | 20/25 / 23/25 | 734 / 528 |
| Atlas combined bounded (general rules) | 30 / 30 | 4/6 / 4/6 | 17 / 15 | 20/25 / 23/25 | 683 / 477 |

## Hand-written Observation sizes (B)

| Example | Baseline | Sol v2 | Astra exact | Astra bounded | Combined exact | Combined bounded | General exact | General bounded |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Research fixture point (integer coordinates) | 16 / 16 | 12 / 12 | 15 / 15 | 17 / 17 | 12 / 12 | 16 / 16 | 14 / 14 | 16 / 16 |
| Camera detection, geolocated on board | 47 / 39 | 43 / 35 | 47 / 39 | 26 / 18 | 43 / 35 | 25 / 17 | 46 / 38 | 26 / 18 |
| Thermal person, ellipse error, altitude, all optionals | 152 / 122 | 142 / 114 | 149 / 119 | 124 / 94 | 142 / 114 | 121 / 92 | 146 / 118 | 121 / 93 |
| RF direction finding (bearing) | 33 / 33 | 23 / 23 | 26 / 26 | 22 / 22 | 23 / 23 | 21 / 21 | 25 / 25 | 21 / 21 |
| Drone camera with laser rangefinder (bearing-range) | 46 / 46 | 28 / 28 | 34 / 34 | 30 / 30 | 28 / 28 | 29 / 29 | 34 / 34 | 30 / 30 |
| Person marks an area on the map | 80 / 80 | 71 / 71 | 57 / 57 | 57 / 57 | 57 / 57 | 57 / 57 | 57 / 57 | 57 / 57 |

## Contribution of tuning

The general-rules profiles use Astra’s existing native units and offsets, Sol’s 36-bit clock and UUIDv4 encoding, and the implicit decimal prefix and high bit. Their constants and feature choices are fixed independently of the training run.

Removing only the fitted tables from the selected Observation layouts keeps their structural choices and strips decimal scales, fit grids, literals, exponent windows, Rice centres and Huffman codes. Both comparisons use the original eval seed.

| Layout | Median (B) | Fit in 51 B | Total across 300 (B) |
| --- | --- | --- | --- |
| Atlas combined exact | 43 / 33 | 63.3% / 68.7% | 14,937 / 13,148 |
| Atlas combined exact (general rules) | 48 / 38 | 58.7% / 67.0% | 16,125 / 14,326 |
| Atlas combined exact with fitted tables removed | 46 / 37 | 60.3% / 68.0% | 15,901 / 14,109 |
| Atlas combined bounded | 31 / 26 | 78.0% / 80.3% | 11,932 / 10,145 |
| Atlas combined bounded (general rules) | 32 / 26 | 77.7% / 80.0% | 12,049 / 10,255 |
| Atlas combined bounded with fitted tables removed | 32 / 26 | 77.7% / 80.0% | 12,014 / 10,226 |

## Sol ideas tested on Astra

Positive numbers are padded bytes saved over 300 records in each mode. The first column of numbers adds the idea alone to Astra. The final two measure removing a kept feature from the chosen layout or swapping in a rejected feature. Marginal savings overlap.

Layout selection uses only training seeds. Tiny gains can reverse on the eval seed because the packet is padded to a whole byte. For non-Observation records, both combined methods use the same exact layout.

The 35-bit clock covers roughly 398 days from 2026-01-01. Older and newer timestamps use the full exact 49-bit escape. The training corpus draws all generated timestamps from 2026, so these results describe the compact window.

The fixed-grid trial can replace Astra’s native scale or offer it alongside a fitted scale under the same selector. A kind keeps the native grid where fitted alternatives fail to pay for their selector bits.

Astra’s corner offsets won in both modes. Exact corners use native integer offsets or binary64 XOR offsets from the first vertex. Bounded corners apply the same offsets after rounding, with a full-precision escape when rounding would merge vertices.

| Record / layout | Idea | Decision | Alone vs Astra, train (B) | Marginal, train (B) | Marginal, eval (B) |
| --- | --- | --- | --- | --- | --- |
| observation exact | Implicit decimal prefix and high bit | Kept | +56 / +56 | +34 / +40 | +35 / +36 |
| observation exact | Per-kind decimal scale prefix | Kept | +25 / +25 | +44 / +48 | +47 / +45 |
| observation exact | Fixed scale and width grids | Kept | +109 / +109 | +65 / +68 | +43 / +37 |
| observation exact | Error literals | Kept | +452 / +452 | +390 / +398 | +333 / +329 |
| observation exact | Float exponent windows | Kept | +375 / +375 | +378 / +373 | +381 / +386 |
| observation exact | Float suffix trimming | Kept | +191 / +191 | +237 / +239 | +259 / +255 |
| observation exact | Rice-coded decimal widths | Kept | +34 / +34 | +43 / +50 | +45 / +43 |
| observation exact | UUIDv4 fixed bits | Kept | +38 / 0 | +35 / 0 | +63 / 0 |
| observation exact | Gamma array lengths | Kept | +3 / +3 | +3 / +3 | +9 / +8 |
| observation exact | Observation presence masks | Kept | +29 / +29 | +24 / +33 | +27 / +24 |
| observation exact | Observation shape tags | Kept | +30 / +30 | +29 / +39 | +32 / +34 |
| observation exact | Clock (36-bit 2026 clock) | Skipped | +152 / +152 | -38 / -40 | -48 / -39 |
| observation exact | Clock (35-bit 2026 clock) | Kept | +189 / +189 | +187 / +194 | +203 / +195 |
| observation exact | Corner IEEE prefixes (prefix) | Skipped | -575 / -575 | -546 / -545 | -755 / -755 |
| observation exact | Corner IEEE prefixes (adaptive) | Skipped | -3 / -3 | -3 / -2 | -8 / -4 |
| observation bounded | Implicit decimal prefix and high bit | Skipped | +5 / +5 | 0 / 0 | +2 / +2 |
| observation bounded | Per-kind decimal scale prefix | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| observation bounded | Fixed scale and width grids | Kept | +21 / +21 | +15 / +15 | +8 / +8 |
| observation bounded | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| observation bounded | Float exponent windows | Kept | +15 / +15 | +12 / +12 | +16 / +16 |
| observation bounded | Float suffix trimming | Kept | +4 / +4 | +2 / +3 | 0 / 0 |
| observation bounded | Rice-coded decimal widths | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| observation bounded | UUIDv4 fixed bits | Kept | +39 / 0 | +36 / 0 | +65 / 0 |
| observation bounded | Gamma array lengths | Kept | -3 / -3 | +1 / +3 | +8 / +7 |
| observation bounded | Observation presence masks | Kept | +37 / +37 | +24 / +37 | +17 / +26 |
| observation bounded | Observation shape tags | Kept | +40 / +40 | +27 / +37 | +31 / +33 |
| observation bounded | Clock (36-bit 2026 clock) | Skipped | +165 / +165 | -32 / -42 | -31 / -32 |
| observation bounded | Clock (35-bit 2026 clock) | Kept | +191 / +191 | +180 / +182 | +183 / +169 |
| observation bounded | Corner IEEE prefixes (prefix) | Skipped | -795 / -795 | -794 / -792 | -1103 / -1102 |
| observation bounded | Corner IEEE prefixes (adaptive) | Skipped | -9 / -9 | -1 / -3 | -10 / -6 |
| position exact | Implicit decimal prefix and high bit | Kept | 0 / 0 | +24 / +24 | +25 / +25 |
| position exact | Per-kind decimal scale prefix | Kept | +1 / +1 | +51 / +51 | +53 / +53 |
| position exact | Fixed scale and width grids | Kept | +192 / +192 | +175 / +175 | +185 / +185 |
| position exact | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| position exact | Float exponent windows | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| position exact | Float suffix trimming | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| position exact | Rice-coded decimal widths | Kept | +2 / +2 | +56 / +56 | +58 / +58 |
| battery exact | Implicit decimal prefix and high bit | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Per-kind decimal scale prefix | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Fixed scale and width grids | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Float exponent windows | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Float suffix trimming | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| battery exact | Rice-coded decimal widths | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| camera exact | Implicit decimal prefix and high bit | Skipped | +73 / +73 | 0 / 0 | 0 / 0 |
| camera exact | Per-kind decimal scale prefix | Kept | +3 / +3 | +1 / +1 | 0 / 0 |
| camera exact | Fixed scale and width grids | Kept | +188 / +188 | +187 / +187 | +173 / +173 |
| camera exact | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| camera exact | Float exponent windows | Kept | +382 / +382 | +406 / +406 | +427 / +427 |
| camera exact | Float suffix trimming | Kept | +470 / +470 | +514 / +514 | +546 / +546 |
| camera exact | Rice-coded decimal widths | Kept | +10 / +10 | +1 / +1 | 0 / 0 |
| task exact | Implicit decimal prefix and high bit | Kept | +79 / +79 | +13 / +56 | +17 / +59 |
| task exact | Per-kind decimal scale prefix | Kept | +82 / +82 | +16 / +60 | +17 / +55 |
| task exact | Fixed scale and width grids | Kept | +190 / +190 | +43 / +58 | +58 / +62 |
| task exact | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| task exact | Float exponent windows | Kept | +299 / +299 | +184 / +205 | +163 / +185 |
| task exact | Float suffix trimming | Kept | -13 / -13 | +9 / +8 | +25 / +17 |
| task exact | Rice-coded decimal widths | Kept | +109 / +109 | +16 / +67 | +17 / +66 |
| task exact | UUIDv4 fixed bits | Kept | +403 / 0 | +414 / 0 | +417 / 0 |
| taskQueue exact | UUIDv4 fixed bits | Kept | +1283 / 0 | +1283 / 0 | +1282 / 0 |
| taskQueue exact | Gamma array lengths | Skipped | -31 / -31 | -31 / -31 | -44 / -46 |
| command exact | Implicit decimal prefix and high bit | Kept | +95 / +95 | +6 / +6 | +8 / +8 |
| command exact | Per-kind decimal scale prefix | Kept | +118 / +118 | +11 / +11 | +18 / +18 |
| command exact | Fixed scale and width grids | Kept | +228 / +228 | +47 / +47 | +40 / +40 |
| command exact | Error literals | Skipped | 0 / 0 | 0 / 0 | 0 / 0 |
| command exact | Float exponent windows | Kept | +290 / +290 | +184 / +184 | +196 / +196 |
| command exact | Float suffix trimming | Kept | -7 / -7 | +11 / +11 | +13 / +13 |
| command exact | Rice-coded decimal widths | Kept | +116 / +116 | +11 / +11 | +18 / +18 |
| taskStateReport exact | UUIDv4 fixed bits | Kept | +290 / 0 | +290 / 0 | +286 / 0 |
| cancel exact | UUIDv4 fixed bits | Kept | +300 / 0 | +300 / 0 | +300 / 0 |
| registration exact | Gamma array lengths | Kept | +70 / +70 | +70 / +70 | +79 / +79 |
| assetDescription exact | Gamma array lengths | Kept | +77 / +77 | +77 / +77 | +79 / +79 |

## Accuracy and independent decoding

Exact layouts preserve every field. Bounded layouts change only supported Observation measurements, area corners and confidence. Each positive error bound stays at or above the input and at or below 1.20× the input. The verified centre shift is at most 1/16 of the decoded scalar bound, circle radius or smaller ellipse axis. That is at most 7.5% of the original bound. Azimuth distance is circular, ellipse orientation stays exact, and the reconstructed interval, circle or ellipse contains the original.

The area policy caps vertex shift at 0.08 m and confidence shift at 0.005. It preserves vertex order and uses the original coordinates when rounding would merge vertices. The rounding policy promises a vertex displacement limit. A rounded area can have a different boundary.

Across the six measured sets, worst shifts were 2.279205 m horizontal (conservative), 1 m altitude, 4 m range, 0.5° azimuth, 0.122322° elevation, 0.077437 m at a vertex and 0.004983 confidence. The largest bound factor observed was 1.199762×.

Each record identifies its layout in its header. Standalone decoding needs the record bytes and the same frozen codec version. Free text uses the existing UTF-8 encoding with the UTF-16 escape. All corner references stay within one record. The bounded tier would require owner approval before it could become authoritative for existing Observations.

## Reproduction

Use Node 24 and zstd. Run npm ci and npm run eval from prototypes/fieldlink-codec-combined. The comparison reads the sibling baseline and Sol codec sources. The corpus file is byte-identical to the Astra and Sol copies.

Run npm run train to regenerate fitted.json. Fitting reads only seeds 9000 to 9012. The evaluator reproduces the file byte for byte and scores the frozen tables on seeds 1000 to 1012, the additional seeds and the hand-written records.

The evaluator passed 282,600 primary round trips across 36 methods, 312,400 focused round trips, 51,600 ablation round trips and 26,488 edge and fuzz round trips. It also checked 360 rejections of combined headers by the older decoder.

[Full HTML report](report.html)
