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
| D5 | 2026-11-26 | Does every program talk only to Core, never directly to each other? | Yes | ADR-0002 |
| D6 | 2026-11-26 | Does Core keep every shared record in one append-only event log, and build the shared picture from it? | Yes | ADR-0003, `GLOSSARY.md` |

## Open questions

| # | Question | Blocks |
| --- | --- | --- |
| Q6 | Does an event log last only one Core run, archived when Core stops, with nothing carried into the next run? | Core storage, Asset identity |
| Q5 | Are gateways and Plugins in scope for this spec, and what exactly is each? | Glossary, Core API callers |
