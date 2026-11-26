# Decision log

The paper trail for the Protocol and Core spec. Each entry records only the
question asked and the owner's answer, with its scope. ADRs and `GLOSSARY.md`
hold the durable results; this log points to them.

## Decisions

| # | Date | Question | Owner's answer | Recorded in |
| --- | --- | --- | --- | --- |
| D1 | 2026-11-26 | Which file holds agent instructions? | `AGENTS.md`, with a one-line `CLAUDE.md` pointer | `AGENTS.md` |
| D2 | 2026-11-26 | Where do issues live? | GitHub Issues on this repo, default triage labels | `docs/agents/` |
| D3 | 2026-11-26 | Is atlas-next the same product as atlas, rebuilt from scratch? | Yes. atlas is reference only | ADR-0001 |
| D4 | 2026-11-26 | Does Protocol own only shared record shapes, and Core own the server and Core API? | Yes | `GLOSSARY.md` |

## Open questions

| # | Question | Blocks |
| --- | --- | --- |
| Q3 | Does every program talk only to Core, never directly to each other? | Core API scope |
