---
status: accepted
date: 2026-11-26
---

# Commands and Asset settings are defined only in Protocol

Every Command is defined once in Protocol. An Asset can only declare Commands from Protocol, never invent its own. We chose this so every Command Interface and Plugin knows exactly what each Command means and takes, at the cost of a Protocol change for each new Command. Asset settings, such as pause, follow the same rule (owner decision D59).
