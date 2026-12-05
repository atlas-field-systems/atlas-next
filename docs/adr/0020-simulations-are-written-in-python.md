---
status: accepted
date: 2026-11-27
---

# Simulations are written in Python

The Simulator, its TUI and every Scenario live in `simulations/` and are written in Python. Everything else stays TypeScript on Node (ADR-0015). We chose Python because Scenarios are scripts the owner wants to write and change quickly, and Python makes that and a small TUI easy. Protocol's definitions are plain JSON Schema, so Python checks the same records without a second validator to maintain.

## Consequences

- A Scenario is a Python script using the Simulator's library, not a data file.
- The repo has a second language: CI and `npm run check` must also run the Python checks.
- Simulated Assets prove a Fieldlink's wire does not depend on TypeScript.
- Offline build and fetch scripts, such as the Fieldlink codec's model fetch and table training, may also be Python (D357). Runtime code stays TypeScript.
- The Fieldlink codec's neural inference is Rust compiled to WebAssembly (ADR-0028). It is the one runtime exception.
