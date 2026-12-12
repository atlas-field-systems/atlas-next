# Command submission

An Operator can pause a Rover while Core has yet to answer a Move To request for a Quadcopter. Switching the inspected Asset must preserve every outstanding request.

## Contract

[Decisions D439, D440, D442 and D443](../decision-log.md) refine [#1](https://github.com/atlas-field-systems/atlas-next/issues/1) stories 37 to 49.

- The Command Interface submits requests in click order for each Asset. This includes creating and cancelling Tasks, reordering the Task queue and changing Pause. Each Asset can proceed independently.
- While an Asset has outstanding requests, its panel controls and waypoint cancellation stay disabled. The map still accepts additional destinations for that Asset.
- A rejected request releases its place in line and identifies the affected Asset in the error. The interface never automatically retries a Task creation. A lost response can mean Core already accepted it.
- A Move To for an aircraft copies the reported altitude in WGS84 ellipsoid metres, including zero. Without a reported altitude, omit the field. Rovers always omit it. This replaces the default altitude in [#90](https://github.com/atlas-field-systems/atlas-next/issues/90) and uses the existing optional field from D72 and D199.
- Only the Picture stream confirms the effect of a request. The Asset still owns its queue under [ADR-0006](../adr/0006-the-asset-holds-the-true-task-queue.md). Core sends the full wanted order under [ADR-0019](../adr/0019-core-sends-the-gateway-the-whole-task-queue.md).

## A missing reply

Start the ten-second clock when each HTTP request leaves the queue. If the reply stalls, release that request, warn the Operator to check the live Picture and allow the next request to proceed. Do not infer that the Asset failed or cancel anything. A gateway waiting for an Asset to confirm a Task has no such deadline.

For each new Task, send a fresh opaque `Idempotency-Key` on `POST /tasks`. Repeating the same key and content in one Run returns the original creation response, even if the Task has progressed. Reusing it with different content returns 409. A refusal reserves no key. Calls without the header keep their old behavior. A second deliberate click gets a new key, even at the same location.

The request ID belongs to the Core API. It never appears in a Protocol record. Core keeps at most one receipt per accepted Task for this Run. The creation response confirms acceptance only. Use the Picture for current progress.

## Verification

Use Chrome against a real Core. Hold one Asset's request while another receives Pause. Check destination order in Core after release. Inspect the accepted Task before and after an aircraft position report. Withhold a reply after Core has accepted a Task. Check that the warning appears, Pause becomes usable and Core retains a single Task. Submit the same request ID twice through the Core API, then reuse it after completion and verify the original receipt. These checks cover the Command Interface and Core API. They do not prescribe how an Asset flies when altitude is omitted.
