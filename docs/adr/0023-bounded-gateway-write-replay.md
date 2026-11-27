---
status: accepted
date: 2026-11-27
---

# Bound gateway write replay to the latest queued write and each Asset registration

A gateway may lose the HTTP reply after Core accepts its write. It retries the same request with the same opaque `Idempotency-Key` to receive the original result, including any generated ID.

Within a run, Core retains the latest accepted queued write for each gateway. The gateway submits these writes in order and waits for a reply before sending the next one. Once Core accepts a later queued write, the earlier write's replay guarantee expires.

Registrations can overlap queued writes. Core retains each Asset's registration receipt for the run, independently of the latest queued write. This bounds retained receipts by the number of gateways and Assets.
