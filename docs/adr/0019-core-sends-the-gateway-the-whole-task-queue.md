---
status: accepted
date: 2026-11-26
---

# Core sends the gateway the whole Task queue

Core's job ends at the gateway: it sends the whole Task queue order it wants for an Asset each time that order changes. The gateway reports back the order the Asset actually holds. How the order crosses the field link (all of it, only changes, batched) is the Fieldlink's choice, because each link knows its own bandwidth. We chose this over Core sending small edits (place before, place after) so Core stays the same for every Fieldlink (ADR-0018).

## Consequences

- ADR-0006 still holds: the shared picture shows the Asset's reported order, with a pending marker while it differs from the order Core wants.
- A Task the Asset leaves out of its reported order shows as a difference, so the operator sees it instead of it vanishing.
