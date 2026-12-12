# Replay the event log from disk

[Issue #1, stories 9 and 24](https://github.com/atlas-field-systems/atlas-next/issues/1) requires Core to keep the evidence and let a reconnecting program catch up within the Run. The current Run's JSON Lines file already has every committed event. Keeping a second copy of every frame in memory makes a long Run cost more memory even when nobody requests replay.

## What callers can rely on

- A subscriber receives a batch only after Core appends and syncs the entire batch. The file stores the original records. Live and replayed frames carry identical Run and sequence cursors.
- A cursor resumes just after its event. `after=0` starts at the beginning. Omitting the cursor follows new events. A cursor from another Run is rejected.
- When a program catches up, events accepted during replay follow the older events in order, once each. Other subscribers can keep receiving live events.
- A failed append leaves the cursor unchanged. A failed rollback stops Core. A read fault ends the affected replay without advancing past the unread event.

## Storage and delivery

Core keeps a sparse index of event numbers and byte positions. Each reader loads one page at a time. A page holds whole events up to 64 KiB, or one larger event. This lets nearby events share a read while bounding the bytes a reconnect needs to scan. The index grows with the number of pages. Core discards it when the Run ends.

The [Run](../adr/0004-a-run-starts-and-ends-clean.md) still starts empty. This changes the replay storage choice in D82. It leaves the [event log](../adr/0003-core-keeps-one-append-only-event-log.md), the [Picture stream](../adr/0024-core-serves-the-shared-picture-as-a-live-stream.md) and the slow subscriber limit intact.

## Verification

Use the event log store tests to check commit failure, replay after a disk fault, and cursor order across large and multibyte records. Use the WebSocket tests to check that a stalled program can reconnect during live traffic.

```sh
node --test core/server/events/*.test.ts
```
