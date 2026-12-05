---
status: accepted
date: 2026-11-26
---

# Every program matches Core's Protocol version exactly

Core refuses any program that connects to it (gateway, Command Interface, Plugin), and any Asset registering through a gateway, built against a different Protocol version, with a clear version-mismatch message. We chose an exact match over compatibility ranges so there is no compatibility code and no two programs read a record differently. The cost is updating everything together.

## Consequences

D79 set the initial Protocol version to 0.0.1. D301 advances it to 0.0.2 for the map data definitions and Admin route changes. D331 advances it to 0.0.3 for Command availability. D335 advances it to 0.0.4 for short IDs. D353 advances it to 0.0.5 for the note text rule.
