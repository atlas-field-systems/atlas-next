---
status: accepted
date: 2026-11-27
---

# API keys never identify callers

An API key only decides whether a caller may connect to Core. It never says which program is calling, because keys may be shared or reused (D143). A gateway identifies itself with the gateway ID Core gives it at gateway registration, sent in an `Atlas-Gateway-Id` header on every later call, including the live-event WebSocket (D144, D147). This holds in every run (D145). We chose a Core-issued ID over a gateway-picked name so names cannot collide and Core keeps owning IDs, as it does for Asset IDs.

## Consequences

- Gateway contact and Asset ownership follow the gateway ID, not the key. Several gateways may share one key.
- The gateway saves its gateway ID to disk for the run and presents it again after its own restart, keeping its Assets.
- An unknown gateway ID (for example after Core restarts into a new run) gets "unknown gateway"; the gateway registers again, then its Assets do (D148).
- Core does not detect two gateways sending the same ID; they count as one gateway (D149).
- Command Interfaces, Plugins and Scenarios acting as an Operator send no gateway ID.
