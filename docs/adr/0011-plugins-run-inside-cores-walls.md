---
status: accepted
date: 2026-11-26
---

# Plugins run inside Core's walls

Plugins always run on the same machine as Core and get their API keys automatically. Gateways and Command Interfaces get API keys from an admin. We chose this over issuing keys to Plugins by hand because that workload is too much. The TUI owns Plugin installation (D68). How Plugins are packaged and distributed is the TUI's to define.

An open run (ADR-0022) needs no API keys at all.
