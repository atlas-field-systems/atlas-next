# Share Picture updates across readers

An Operator with several screens and a connected gateway should see the same change as an Operator with one screen. Adding another screen should cost Core another send. It should not require Core to recalculate which Tasks changed.

## Behavior

- A new reader receives a snapshot matching `GET /picture`. A gateway receives only its Assets, their Tasks and Task queues. Both rules apply on reconnect.
- A committed change reaches everyone who can see it. A reader joining as its gateway regains contact gets current contact in its snapshot. Existing readers receive the change exactly once.
- Repeated reports with the same value remain in the event log and cause no Picture update. A failed append changes neither stream.
- A gateway timeout can change contact, Task staleness and queue staleness together. An Observation replacing another in a thread adds the latest visible record and removes the previous one.
- Admission, backlog and reconnect remain independent for every socket.

## Design

Core compares the current views with one shared baseline. It encodes a change once per audience, meaning all full readers or readers for the same gateway. The last reader leaving releases the baseline. A new reader always gets a fresh snapshot.

A battery, position, camera, setting or Command availability report changes one Asset view. Read just that Asset. For other writes, use the full view so derived changes still come from the same rules as `GET /picture`. This trades a scan on less frequent changes for keeping the derivation rules in one place.

## Verification

Use real Core HTTPS and WebSocket clients. Subscribe at different points, change Assets belonging to different gateways, repeat a value, then read through a known later change. Compare frames with the public picture. The contact timeout, Observation thread, deletion and stalled reader tests cover the other transitions.

See [issue #1](https://github.com/atlas-field-systems/atlas-next/issues/1), [ADR-0024](../adr/0024-core-serves-the-shared-picture-as-a-live-stream.md), D181, D182, D189 and D190.
