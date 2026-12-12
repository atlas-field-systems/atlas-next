# Atlas state machines

A lifecycle is implicit when earlier events determine which actions can take effect, and the code tracks that history through flags, records, timers, or handles. This inventory covers Core, the gateway, both management TUIs, and the Simulator. Protocol validates individual records. The modules below decide what an incoming record means given the current state.

## Make the transition explicit where it owns behavior

- **Task progress.** Core now handles queue confirmation, cancellation requests, and progress reports in one transition function. `Tasks` commits the resulting records and wanted order together. The Task type requires a reason for failure and gives only unfinished Tasks a cancellation request. [Task lifecycle](../core/server/tasks/task-lifecycle.ts) · [Task storage and queues](../core/server/tasks/tasks.ts)
- **Scenario screen.** One status controls which actions the screen accepts. After Run starts, the screen ignores queued Run presses. Stop requests cancellation once and shows `Stopping` until the Scenario finishes cleanup. [Scenario screen](../simulations/tui.py) · [TUI tests](../simulations/test_tui.py)

Task contact, the difference between wanted and reported order, and Pause acknowledgement are derived from independent facts. Keeping those facts separate ensures a contact timeout can mark a Task stale while preserving its progress and cancellation request. Docker, SQLite, and WebSocket handles already represent transitions owned by those systems. Keep those sources authoritative.

## Core

| Lifecycle | What drives it | Where to change it |
| --- | --- | --- |
| Run and event log | Startup creates an empty run. Accepted writes append before updating memory. A write failure rolls back. A failed rollback stops Core. Shutdown closes the run and preserves its log. | [Run](../core/server/events/run.ts), [startup and shutdown](../core/server/index.ts), [event log store](../core/server/events/event-log-store.ts) |
| Core mode | Configuration is read at startup. Open runs bypass authentication for testing. Settings changes take effect on restart. | [Settings](../core/server/assets/settings.ts), [startup](../core/server/index.ts) |
| Gateway registration and contact | Register a gateway, refresh contact on traffic, time out, then restore contact on the next request or heartbeat. Core owns this timer. | [Registration](../core/server/assets/registration.ts), [contact](../core/server/assets/contact.ts) |
| Asset identity, contact, and Command availability | Register with a fixed description, then re-present the same ID within the run. The Asset reports its Command availability at registration and whenever it changes. The Fieldlink reports contact. Core derives effective contact from the report and the gateway's contact. | [Registration](../core/server/assets/assets.ts), [Asset picture](../core/server/assets/reports.ts) |
| Task progress and cancellation | Create pending. A queue report can confirm queued. An Asset progress report can move directly to running or an outcome. An outcome is final. Cancellation requests persist until an outcome. | [Task lifecycle](../core/server/tasks/task-lifecycle.ts) |
| Task queue reconciliation | Operator edits wanted order. Asset reports its own order. Core stores the report and derives `awaitingAsset` from the difference among waiting Tasks. | [Tasks](../core/server/tasks/tasks.ts), [ADR-0019](adr/0019-core-sends-the-gateway-the-whole-task-queue.md) |
| Pause acknowledgement | A request and an Asset setting report update separate values. Equality confirms the requested setting. Task progress stays independent. | [Pause requests and reports](../core/server/assets/assets.ts) |
| Write replay | In-flight requests share a result. A successful registration retains its receipt for the run. Each gateway's latest accepted queued write replaces its previous receipt. | [Gateway writes](../core/server/http/gateway-writes.ts), [ADR-0023](adr/0023-bounded-gateway-write-replay.md) |
| Event log and Picture streams | The event log reads pages from disk after a cursor, then follows live writes. Picture readers get their own initial snapshot and share later changes for their audience. Authorization, disconnect, and backlog checks end delivery. | [Event delivery](../core/server/events/live-events.ts), [picture comparison](../core/server/events/picture.ts) |
| Event tickets | Issue a short-lived ticket, then consume it once or expire it. Stream delivery checks the associated session after consumption. | [Event tickets](../core/server/events/event-tickets.ts) |
| Accounts and sessions | Set up the first Admin. Create, change roles, or remove accounts subject to the last-Admin rule. Login starts a session. A password change, deletion, or restart invalidates it. | [Accounts](../core/server/admin/accounts.ts) |
| API keys | Issue or configure a key. Revocation withdraws access and disconnects its streams and Object transfers. | [API keys](../core/server/admin/api-keys.ts), [startup](../core/server/index.ts) |
| Operating area | An Admin sets one area or clears it. Core stores the area and changes which tiles are protected together. A move or clear cancels the previous preparation. After a restart Core keeps the area and its held tiles. Further downloads require an Admin action. | [Operating area](../core/server/map/operating-area.ts), [tile cache](../core/server/map/tile-cache.ts), [ADR-0027](adr/0027-core-serves-map-data-itself.md) |
| Plugin registration | Register an ID or re-present a known ID. Core accepts Plugin Observations under a registered ID for the run. | [Plugin routes](../core/server/plugins/plugins.ts) |
| Objects | Stage an upload, publish it with its log record, or clean up on failure. Deletion records a tombstone and removes the file. Transfers end on completion or key revocation. | [Object routes](../core/server/http/objects.ts) |
| Geo features and Observation threads | Geo features can be created, replaced, and deleted. Every Observation is retained. A newer Observation in a thread changes which record the picture shows. | [Geo features](../core/server/map/geo-features.ts), [Observations](../core/server/observations/observations.ts) |

## Command Interface

The [Command Interface](../interface/src/task-queue.ts) keeps a separate line of pending requests for each Asset. A reply, refusal or ten-second HTTP timeout lets the next request for that Asset proceed. Core recognizes a duplicate Task submission by its request ID during the Run. Other Assets stay available. A lost reply can leave the outcome unknown, so the Command Interface never retries Task creation automatically. See [Command submission](specs/command-submission.md).

## Gateway

| Lifecycle | What drives it | Where to change it |
| --- | --- | --- |
| Core registration and run recovery | Start with saved bindings or register fresh. An unknown gateway triggers re-registration and rebinds connected Assets in the new run. | [Core Run](../gateway/core-run.ts), [binding store](../gateway/binding-store.ts) |
| Asset registration and state readiness | Persist an attempt before sending it. Confirm a binding from the reply. Await the first complete Asset state before welcoming the Asset. Within a Run, a returning identity can reuse its prior binding and cached state. A new Run gives each connected Asset a new Asset ID. | [Core link](../gateway/core-link.ts) |
| Picture subscription | Connect, read a snapshot and updates, and synchronize Asset watchers. A disconnect clears the stream's picture and schedules a reconnect. The Core link retains the last known state until an update or run change. | [Picture synchronization](../gateway/task-sync.ts), [Core link](../gateway/core-link.ts) |
| Gateway writes | Each Run orders its writes. Retry the same write with the same key after an interruption. A new Run aborts old requests and has its own queue. | [Core Run](../gateway/core-run.ts) |
| IP session and contact | Await hello, serialize registration for the link identity, send `welcome` with the Asset ID, then handle frames and heartbeats. When a new Run registers a connected Asset, send a second `welcome` with its new Asset ID (D337). A newer session can replace the active socket. Only the active session reports contact loss. | [IP Fieldlink](../gateway/ip.ts) |
| Object framing | An Object header requires the next frame to contain the advertised bytes. After that frame, the socket accepts normal frames while the upload awaits a result. | [Asset frames](../gateway/asset-frames.ts) |
| Gateway TUI | Navigate tabs or hand the terminal to an editor. Validate and save a draft before applying it on restart. Show startup, listening, and contact from runtime state. | [Terminal](../gateway/terminal.ts), [runtime](../gateway/runtime.ts) |

The gateway’s [Core Run module](../gateway/core-run.ts) moves through `registering`, `restoring`, and `ready`. An unrecoverable error ends recovery in `failed`. HTTP writes and the Picture stream share the same recovery operation. Writes received during `restoring` wait for that run's bindings. Writes from a previous run fail with `Core run changed`. Task sync reconnects through the Run module, which supplies the current Gateway ID. The Core link owns Asset bindings and sessions. [Gateway recovery tests](../gateway/core-link-recovery.test.ts)

## Core TUI and Simulator

| Lifecycle | What drives it | Where to change it |
| --- | --- | --- |
| Core installation | Install and build, start, stop, update, or remove the container. Status comes from the installed configuration and a Core probe. | [Installation](../core/tui/lifecycle.ts) |
| Plugin installation | Stage its configuration and key, then publish. Docker controls start and stop. Removal stops the container, revokes the key, and removes configuration. | [Installation](../core/tui/lifecycle.ts) |
| Core TUI menu | Prompt for one action at a time and return to the menu. First Admin setup hides password input and restores it on completion or interruption. | [Core TUI](../core/tui/cli.ts) |
| Scenario screen and execution | Configure, start, run, optionally stop, and show a result. The runner acquires and releases connections and temporary processes. | [Simulator TUI](../simulations/tui.py), [runner](../simulations/runner.py), [process lifecycle](../simulations/scenario.py) |
| Simulator picture reader | Share one reader while there are subscribers. An event log reader temporarily holds the connection. The Picture reader reconnects with a fresh snapshot. | [Operator client](../simulations/operator_client.py) |
| Simulated Asset connection, reports, and uploads | Reconnect with a hello that includes freshly computed Command availability. While disconnected, retain the latest Task report per Task. A pending upload ends on acknowledgement, timeout, disconnect, or a run change. | [Simulated Asset](../simulations/simulated_asset.py) |
| Simulated Asset execution | Select wanted work, start one Task, and finish or cancel it. Pause gates progress. The trajectory and orbit code owns movement independently of connection state. | [Simulated Asset](../simulations/simulated_asset.py) |
