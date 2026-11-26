---
status: accepted
date: 2026-11-26
---

# Every program matches Core's Protocol version exactly

Core refuses any program that connects to it (gateway, Command Interface, Plugin), and any Asset registering through a gateway, built against a different Protocol version, with a clear version-mismatch message. We chose an exact match over compatibility ranges so there is no compatibility code and no two programs read a record differently. The cost is updating everything together.

## Consequences

Versioning starts with the first release, at 0.0.1. Before that release the version stays 0.0.1 and does not change with Protocol edits; Git holds the history (D79).
