---
status: accepted
date: 2026-11-26
---

# Core keeps one append-only event log

Core appends every shared record to one event log that is never edited. The shared picture is built from the log. We chose this over storing only current state so every outcome can be replayed and kept as evidence.
