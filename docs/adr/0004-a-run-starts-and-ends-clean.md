---
status: accepted, amended by ADR-0010
date: 2026-11-26
---

# A run starts and ends clean

An event log covers one Core run. Core keeps no track of past runs: nothing carries over (except administrative data and settings, see ADR-0010), nothing is reconciled. Core assumes each run starts clean and ends clean, and does no crash recovery. Making sure the environment is right before and after a run is the user's job, not Core's. We chose this to keep the whole system simple.
