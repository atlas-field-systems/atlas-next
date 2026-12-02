# Stateless Fieldlink codec experiments

**Atlas exact v2** reduced the Observation median from **55 B to 46 B** standalone and from **47 B to 35 B** with shared IDs. At a 51 B payload limit, fit rose from **44.0% to 59.0%** standalone and from **60.7% to 65.3%** with shared IDs. The plain point fixture dropped from 16 B to 12 B in both modes.

## Measurements

Each experiment ran on the original corpus. Medians and fit use the 300 generated records per type and count whole payload bytes, including the codec header. Shared context uses 8-bit aliases for IDs the receiver already has. Other medians are shown only when either value changes relative to Atlas exact. Each pair is standalone / with shared IDs.

| Atlas exact layout | Observation standalone median / fit | Observation shared median / fit | Other record medians, B | Decision and tradeoff |
| --- | ---: | ---: | --- | --- |
| **Baseline** | 55 B / 44.0% | 47 B / 60.7% | Position 19/19, battery 4/4, contact 2/2, camera 13/13, Task 51/21, Task queue 66/6, Command 18/18, Task state report 18/3, cancel 18/3, registration 6/6, Asset description 5/5, setting 2/2 | Decimal scale and magnitude length are written on each decimal. |
| Decimal prefix | 53 B / 48.3% | 44 B / 61.7% | Position 17/17, battery 3/3, camera 11/11 | Kept. Use a 1-bit decimal tag, prefer a scale per number kind and omit the leading magnitude bit. Uncommon scales take the 4-bit escape. |
| Rice widths | 54 B / 46.7% | 44 B / 61.3% | Position 17/17, battery 3/3, camera 11/11 | Dropped from v2. Rice-code the difference from a typical magnitude width, with a capped unary prefix and the leading magnitude bit implied. Fixed scales already cover most hits in the combined format. |
| Fixed scales | 51 B / 51.0% | 40 B / 62.7% | Position 15/15, battery 3/3, camera 9/9, Command 19/19 | Kept. One or two preset scale/width pairs per number kind. Only use a pair when it exactly reconstructs the input. Computed Commands often pay a fallback bit. |
| Error literals | 53 B / 48.0% | 43 B / 62.0% | | Kept. A 3-bit index encodes common metre and angle error values. An uncommon value pays the 3-bit escape and keeps its full precision. |
| Float exponents | 53 B / 48.0% | 45 B / 62.3% | Task 50/20 | Kept. Eight exponents per number kind use 3 bits in binary32 and binary64. Nonnegative kinds can omit the sign in that window. Outliers carry their IEEE sign and exponent. |
| Float suffixes | 54 B / 46.0% | 46 B / 62.0% | Command 19/19 | Kept. Omit 8, 16 or 24 trailing zero fraction bits when present. V2 uses one prefix for the exponent and suffix choices. A dense fraction still uses all its bits. |
| 36-bit time | 53 B / 46.7% | 46 B / 61.7% | | Kept. A static epoch covers January 2026 through March 2028 with one selector bit. Other timestamps use the full 49-bit time after the selector. |
| 35-bit time | 53 B / 46.7% | 45 B / 61.7% | | Dropped from v2. It reaches February 2027 and pays the same escape outside it. The 36-bit layout tied on both Observation medians and fit after combining the changes. |
| UUIDv4 | 54 B / 44.7% | 47 B / 60.7% | Task 50/21, Task queue 63/6, Task state report 17/3, cancel 17/3 | Kept. Omit the six version and variant bits on canonical lowercase UUIDv4. Other IDs pay one extra selector bit. |
| Gamma array lengths | 55 B / 44.0% | 47 B / 60.7% | Task queue 67/7, registration 5/5 | Dropped from v2. Elias gamma favors tiny lengths, with an offset of three for area corners. It improves registration and grows Task queues. |
| Presence and tags | 54 B / 44.7% | 47 B / 61.0% | | Kept. Give point Observations and common optional-field combinations short prefix codes. Rare presence masks grow from 4 to 6 bits. |
| Area prefixes | 55 B / 44.0% | 47 B / 60.7% | | Kept. Reuse identical high IEEE bits from the preceding corner of the same Observation, independently by axis. An unshared coordinate pays a selector bit. Standalone area median drops 82 B to 74 B, and shared-ID area median drops 79 B to 67 B. |
| **Atlas exact v2** | **46 B / 59.0%** | **35 B / 65.3%** | Position 15/15, battery 3/3, camera 9/9, Task 49/21, Task queue 63/6, Task state report 17/3, cancel 17/3 | Combines the kept ideas. It uses the original one-byte header and has a fixed decoder. |

The v2 Observation p95 is **113 B** standalone and **107 B** with shared IDs, down from **125 B** and **114 B**. Across the 50 generated areas, medians dropped from **82/79 B** to **66/61 B**. Area prefix sharing alone didn't make more of those areas fit within 51 B. Among the 114 Observations carrying neither descriptions nor IDs, the standalone median went from **42 B to 31 B**, and fit went from **90 to 95 records**.

## What the results depend on

- The static number and presence choices reflect common values in the generator and its separate calibration seed. All generated timestamps fall in 2026. The 36-bit form runs from `2026-01-01T00:00:00.000Z` through `2028-03-06T08:44:36.735Z`. Out-of-window timestamps round-trip and cost one extra bit over baseline.
- Four additional Observation seeds produced standalone medians of 43–46 B for v2 and 54–56 B for Atlas exact. With shared IDs, the ranges were 36–38 B and 47–48 B. These samples use the same generator. Real-traffic rates for literal hits, short exponents and trailing zeros need field data.
- An embedded implementation would need small static tables, IEEE binary32 and binary64 bit access, and at most one previous corner per area. There is no trained dictionary in the codec. The encoder checks exact reconstruction before choosing a scaled form. Encode time and embedded code size were outside this measurement.
- The one-idea layouts use a reserved experiment header code and a matching static decoder profile supplied by the evaluator. The combined format uses its own header code and decodes directly. Probe selection costs no payload bytes. Descriptions still use UTF-8, with a raw UTF-16 escape to preserve unpaired code units exactly.
- Adding Rice widths or gamma lengths to v2 did not improve either headline median. A 35-bit time field tied v2 on the headline corpus, so the combined format keeps the longer window.

## Verification

`npm run eval` ran 3,925 records through 30 methods in both context modes. All **235,500 round trips passed**, including Protocol validation and exact equality for exact methods. The existing lossy tiers ran with the baseline quantizers and bound checks. Another 520 exact round trips exercised extreme finite numbers, negative zero, timestamp escapes, Unicode, non-v4 IDs and aliases beyond the 8-bit range. A separate check ran 19,500 round trips over randomized position records, including arbitrary finite binary64 altitudes.
