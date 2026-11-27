---
status: accepted
date: 2026-11-26
---

# Core is the only hub

Core is the hub of the operational layer. Command Interfaces, gateways and Plugins talk only to Core, never to each other. A gateway relays Asset traffic and reports Asset contact, but never directs an Asset. We chose this over peer-to-peer links so Core always holds the full picture, at the cost of Core being on every path.
