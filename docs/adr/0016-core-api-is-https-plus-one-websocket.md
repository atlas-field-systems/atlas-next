---
status: accepted
date: 2026-11-26
---

# The Core API is HTTPS plus one WebSocket

Every program talks to Core the same way: HTTPS for requests, and one WebSocket per connected program for live events from the event log. This holds for Command Interfaces, gateways and Plugins. We chose standard web transport because the Core API is meant to be set in stone and every language and browser supports it. Slow links never see it; they sit behind a Fieldlink.
