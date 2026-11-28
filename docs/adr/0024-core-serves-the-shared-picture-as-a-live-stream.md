---
status: accepted
date: 2026-11-28
---

# Core serves the shared picture as a live stream

On its one WebSocket (ADR-0016), Core offers the Picture stream: the whole shared picture as the first frame of every connection, then every record that changes, so the stream always matches what `/picture` would show (D180 to D182). Gateways get it filtered to their own Assets, replacing the gateway-only Asset state frames (D189). The raw event log stream, with its cursor, stays for evidence and replay.

We chose this over two alternatives. Clients rebuilding the picture from the event log would copy Core's rules for contact, stale Tasks and awaiting Asset into every Command Interface. A snapshot plus a cursor would make every client track a cursor across reconnects. A fresh snapshot on every connect is simplest, and the operational layer can afford whole records (ADR-0018).

## Consequences

- Only Core decides what the shared picture shows. Command Interfaces, Plugins, the Simulator and gateways render or act on it, never derive it.
- A client that falls too far behind is disconnected and reconnects to a fresh picture (D190).
- The picture carries everything a gateway needs, including requested Asset settings awaiting the Asset (D188).
