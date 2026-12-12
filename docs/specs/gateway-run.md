# Gateway recovery within and across Runs

[Atlas #1](https://github.com/atlas-field-systems/atlas-next/issues/1) requires an Asset to keep its ID across reconnects and receive a new one in a new Run. [Design map #219](https://github.com/atlas-field-systems/atlas-next/issues/219) asks where the gateway should enforce that distinction.

## Operator outcomes

- While Core is unreachable, an Asset already known to the gateway can rejoin with its last orders. A new Asset waits for Core to assign an ID. Reports wait in order.
- When Core still recognizes the Gateway ID, the gateway resumes the same queue. A lost reply retries with the same key before any later write can replace its receipt.
- When Core rejects the Gateway ID at registration, pending work for that Run fails even if Core never finishes an old reply. A new Run starts with its own queue. Connected Assets get a fresh welcome. Disconnected Assets register afresh if they return.
- An unknown saved ID prompts immediate fresh registration. If Core restarts again while the gateway restores Assets, the gateway announces the failed attempt and waits one second before trying again.
- New reports received while the gateway restores connected Assets wait for the new bindings. The first report uses the new Asset ID. A late reply cannot replace a binding, acknowledge a write or supply orders across Runs.
- On gateway restart the binding store must be writable before the gateway clears old contact. A returning Asset must present its original description.

## Ownership

The gateway's [Core Run module](../../gateway/core-run.ts) owns registration, recovery and write order. HTTP and Picture stream rejections join one registration attempt. A request to recheck the ID keeps the current Run alive until Core rejects it. Each accepted ID scopes the HTTP client, Picture stream and cancellation of outstanding work. Registrations can overlap writes because Core keeps their receipts separately.

The [Core link](../../gateway/core-link.ts) owns link identities and Asset sessions. It restores bindings and Command availability before queued writes resume. It looks up the current Asset ID at send time. Task sync manages the live Picture connection and delivers orders. The Run module chooses which Gateway ID to use each time it connects.

No change to Protocol, Core storage or the Fieldlink. See [clean Runs](../adr/0004-a-run-starts-and-ends-clean.md), [write replay](../adr/0023-bounded-gateway-write-replay.md), [Picture stream](../adr/0024-core-serves-the-shared-picture-as-a-live-stream.md) and [D408 to D412](../decision-log.md).

## Verification

Run `node --test gateway/*.test.ts` from the repository root. The recovery tests use a fake Core to interrupt HTTP replies and Picture connections independently. Real Core tests check that the gateway registers Assets, forwards reports and delivers Tasks and settings.
