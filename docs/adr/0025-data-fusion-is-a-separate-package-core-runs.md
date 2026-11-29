---
status: accepted
date: 2026-11-29
---

# Data fusion is a separate package Core runs

Data fusion takes in Observations, Asset positions and terrain and puts out Tracks (D196, D207). It lives in its own top-level package, like `protocol/`, and Core runs exactly one fusion module per run in its own process, chosen in Core settings (D197, D205, D209). A fusion module is not a Plugin.

A fusion module sees only plain inputs and returns only Track changes: no network, no Core API, no event log access (D210). Given the same inputs, order and clock, it produces the same Tracks (D211). v1 modules are TypeScript (D213). Terrain is one call, "height at this point", answered first from a local elevation file and later by Data feeds (D216).

We chose this over fusion as an ordinary Plugin, and over fusion written straight into Core. Fusion is core functionality, so it should not depend on an optional program connecting over the Core API. Keeping it a separate package behind a plain-data seam lets the same module run identically in Core and in a test harness, so different fusion approaches can be built and evaluated against each other.

## Consequences

- Core grows beyond a store and relay: it computes Tracks.
- The harness and evaluations are deferred (D212); the seam must still keep them possible.
- A fusion module in another language would need a separate process, which the plain-data seam allows but v1 does not build.
