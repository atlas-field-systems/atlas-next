---
status: accepted
date: 2026-11-26
---

# Core never knows radio identities

The gateway, through its Fieldlink, recognizes a returning Asset by its radio identity (such as a Meshtastic node ID) and maps it to its Asset ID. Core never sees or stores radio identities. We chose this so radio details stay in the tactical layer and new radio types never change the Core API.

## Consequences

Because a returning Asset keeps its ID even when its gateway restarts mid-run (D64), the gateway must keep its radio-to-Asset-ID map for the whole run.
