---
status: accepted
date: 2026-11-26
---

# Administrative data carries over between runs

Amends ADR-0004. Administrative data carries over between runs: user accounts, so operators are authenticated when they log in on a Command Interface, and API keys for gateways and Command Interfaces. The shared picture and event log still start from nothing each run. Core and Plugin settings, set from the TUI, also persist and apply on restart (D39, D40). Without this, accounts and keys would have to be set up again before every run.
