---
status: accepted
date: 2026-12-05
---

# The Fieldlink codec's neural inference runs in Rust, as WebAssembly

The Fieldlink codec's neural tier runs its integer inference in Rust, compiled to one WebAssembly file that ships inside `@atlas/fieldlink-codec` (D354, D358). Everything else in the codec, and every other runtime program, stays TypeScript on Node (ADR-0015). Callers use the same TypeScript API and never see which engine runs (D351).

We chose this because the pure TypeScript inference (D348) took 20 to 45 s per long note on x86, where research C++ took about 0.3 s, and a Raspberry Pi class Asset is slower still. We chose WebAssembly over a native Node addon so one file runs on every machine with no per-platform builds, as D348 wanted. A native addon would be faster on the Pi but needs a build for each platform.

## Consequences

- The repo has a third language. Only the neural inference is Rust. New runtime code still defaults to TypeScript.
- The built WebAssembly file is committed, built with a pinned Rust version, and CI fails if a rebuild differs (D362). Running checks or installing the codec never needs Rust.
- Once the Rust engine is proven bit-identical, the TypeScript inference is deleted, not kept as a fallback (D360).
- The decoder rejects any frame whose neural token count is above one fixed cap, so a damaged frame cannot stall a gateway. The encoder's work limit can never exceed that cap, and the cap is never raised (D359).
- If the Pi check (#151) shows WebAssembly is too slow, a native build is a new decision, not a quiet swap.
