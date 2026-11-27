---
status: accepted
date: 2026-11-27
---

# Core can run open, for testing only

A Core setting, `open`, turns off API keys and account logins for a run, so throwaway runs, CI and Scenarios need no credentials (D103, D136). It is set in Core's settings file from the Core TUI and applies on restart, like every Core setting (D40, D137). In an open run every caller acts as an Admin (D140). We chose a setting over a localhost bypass because Docker blurs what is local. This loosens ADR-0009 and ADR-0011 for open runs only.

## Consequences

- Stored accounts and API keys stay on disk and are ignored; admin changes made in an open run save as usual (D141).
- An open run is always visible: Core warns at startup, the Core TUI shows OPEN, and the event log starts with `{ type: "openRun" }` (D138, D142).
- Gateway identity does not depend on keys (ADR-0021), so gateways stay distinct in an open run.
