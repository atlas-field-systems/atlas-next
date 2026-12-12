# Proposed recovery after a Core crash

**Status: proposed.** D438 keeps [ADR-0004](../adr/0004-a-run-starts-and-ends-clean.md) in force. A restart always creates an empty Run. This proposal needs a separate owner decision before implementation.

## Field problem

Core loses power while an Asset is carrying out a Task. The Asset may finish it or lose contact before Core returns. The previous event log establishes what Core recorded. It cannot establish what the Asset is doing now.

## Recommendation

Start with a read-only, offline review of the interrupted Run. Keep the old identifiers, event order and last reported contact visible as historical evidence. Never add historical rows to a live Picture or send old orders through a gateway.

A review should answer two questions before the Operator issues work again.

1. Which Tasks lacked a final outcome when recording stopped?
2. Which requests, such as Pause or cancellation, lacked confirmation?

Leave Asset identity across Runs unconfirmed. A matching display name, a similar position or a short ID alone cannot establish continuity. The gateway owns the link identity under [ADR-0017](../adr/0017-core-never-knows-radio-identities.md).

## Why replay alone cannot resume a Run

- Core writes a batch of JSON lines and then syncs it. A crash can leave a complete-looking prefix of a batch. A resumable log would need durable evidence of which complete batches committed.
- [ADR-0006](../adr/0006-the-asset-holds-the-true-task-queue.md) makes the Asset authoritative. Its last reported order and Core's wanted order can both be out of date. A reconnect must collect current progress and queue state before any old request could be reconsidered.
- A gateway can lose the response to a successful write. Resuming the same Run would require restoring the corresponding receipt with the write under [ADR-0023](../adr/0023-bounded-gateway-write-replay.md).
- Observation ground areas depend on terrain available at ingestion. The raw measurement alone does not reproduce that view if the terrain changes. Deleted Objects may no longer exist.

## Proof required before considering live recovery

Use a Simulator scenario with two Assets. Interrupt Core during a queue change, after acknowledgement is lost and during a Pause request. Let one Asset finish and keep the other offline. Reconnect in both orders.

- The review labels incomplete evidence. It never invents a final state or changes the original file.
- A completed Task never runs again. A pending cancellation never appears confirmed without an outcome.
- The offline Asset stays unconfirmed. Reviewing or dismissing the previous Run emits no Task, setting or queue request.
- A clean start still works when the previous archive is missing, unreadable or from another Protocol version.

## Decisions before implementation

Should review run as a separate offline tool or inside the Command Interface? An offline tool keeps past Runs out of Core. Live resumption would also require decisions on identity across Runs, ownership of reconciliation, and what an Operator can authorize when only some Assets have returned.
