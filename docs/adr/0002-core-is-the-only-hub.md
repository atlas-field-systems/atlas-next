---
status: accepted
date: 2026-11-26
---

# Core is the only hub

Every program (operator apps, Assets, gateways, Plugins) talks only to Core, never directly to each other. A gateway only relays between an Asset and Core. We chose this over peer-to-peer links so Core always holds the full picture, at the cost of Core being on every path.
