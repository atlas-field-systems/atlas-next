---
status: accepted
date: 2026-11-26
---

# Only the tactical layer is built for low bandwidth

Before designing a part for low bandwidth, check whether its links really are low bandwidth. The operational layer (Command Interface to Core, Core to gateways and Plugins) runs on IP and is not, so it stays simple: send whole records, not compact deltas. Only the tactical layer (a gateway's Fieldlinks to its Assets) is built for low bandwidth, and each Fieldlink decides how. We chose this so bandwidth tricks never complicate the parts that don't need them.
