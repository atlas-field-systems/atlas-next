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
| D7 | 2026-11-26 | Does an event log last only one Core run, with nothing carried into the next? | Yes. Core tracks no past runs, assumes clean start and end, no crash recovery. The environment is the user's job | ADR-0004 |
| D8 | 2026-11-26 | When a run ends, is its event log written out and kept? | Yes. Every log is kept: the event log and every program's diagnostic logs | `GLOSSARY.md` |
| D9 | 2026-11-26 | Does each program keep its own diagnostic logs, with Core keeping only its event log and its own diagnostic log? | Yes. The user collects logs from each machine | this log |
| D10 | 2026-11-26 | Does Core give each Asset a fresh ID every run? | Yes. The Asset registers, Core assigns the ID and returns it so the Asset knows its own ID | `GLOSSARY.md` |
| D11 | 2026-11-26 | Does an Asset send a description of itself at registration, fixed for the run, which Core uses to reject work it can't do? | Yes | `GLOSSARY.md` |
| D12 | 2026-11-26 | Is a Task the only unit of work, one Task for one Asset, with no plans? | Yes | ADR-0005, `GLOSSARY.md` |
| D13 | 2026-11-26 | Does the Asset own its Task queue and decide order? | Partly. The Asset holds an ordered list and runs Tasks in that sequence. It never reorders or optimizes them. How the order is set was open (Q13), settled by D74 | `GLOSSARY.md` |
| D14 | 2026-11-26 | Is Task order explicit, with the operator placing each Task in the queue and new Tasks at the end by default? | Yes | this log |
| D15 | 2026-11-26 | Is the Asset's copy of its Task queue the truth, with reorders pending until the Asset confirms? | Yes | ADR-0006 |
| D16 | 2026-11-26 | Can the operator cancel any unfinished Task, with the Asset deciding how to stop safely and confirming? | Yes | this log |
| D17 | 2026-11-26 | When an Asset is out of contact, are its Tasks shown as unknown (last state, marked stale) rather than failed or done? | Yes | `GLOSSARY.md` |
| D18 | 2026-11-26 | Is an Asset out of contact after a timeout the Asset declares? | No. The gateway or its Fieldlink judges contact, since each field link has its own check-in tolerance. Which one is open (Q18) | `GLOSSARY.md` |
| D19 | 2026-11-26 | Are gateways and Fieldlinks part of the design? | Yes. Assets and gateways run on the edge. A gateway runs several Fieldlinks (Meshtastic, maybe custom). Same shape as atlas | `GLOSSARY.md` |
| D20 | 2026-11-26 | Does the Fieldlink judge each Asset's contact, the gateway report it, and Core judge only the gateway's own contact, with a lost gateway making all its Assets out of contact? | Yes | this log |
| D21 | 2026-11-26 | (Owner's framing) How are the layers split? | Strategic layer: Command Interface, Core, gateways. Tactical layer: gateway to Asset through a Fieldlink, over non-IP links | `GLOSSARY.md` |
| D22 | 2026-11-26 | Does every Asset reach Core through a gateway, even one on IP? | Yes. Worth the inefficiency so the Core API and Core-to-gateway contract are set in stone. Variation goes in Fieldlinks, such as an IP Fieldlink | ADR-0007 |
| D23 | 2026-11-26 | Reword ADR-0002: gateways relay and report contact, never direct Assets; drop Plugins until Q5 settles? | Yes | ADR-0002 |
| D24 | 2026-11-26 | Are Plugins out of scope for this spec? | No. Plan for Plugins early so they are not a nightmare to bolt on later. How is open (Q5) | this log |
| D25 | 2026-11-26 | Do Plugins and gateways share one way of connecting to Core? | Yes. Plugins also need Plugin-specific API parts | ADR-0008 |
| D26 | 2026-11-26 | Can a Plugin create Tasks? | Yes. Core does not restrict it: less code, more open. Plugins that shouldn't, aren't built to | ADR-0008 |
| D27 | 2026-11-26 | Split the strategic and tactical systems into separate glossaries, specs or repos? | No. Keep them together | this log |
| D28 | 2026-11-26 | (Follows D25) Add Plugins back to ADR-0002 | Done | ADR-0002 |
| D29 | 2026-11-26 | Is every connected program fully trusted, with no per-program permissions? | Yes | ADR-0009 |
| D30 | 2026-11-26 | Does the user give Core a key for each allowed program before a run? | No, too much work. Plugins always run on Core's machine and get keys automatically. Gateways and Command Interfaces get API keys. Plugin distribution decided later | ADR-0011 |
| D31 | 2026-11-26 | (Owner reversal of part of D7) Does anything carry over between runs? | Yes: administrative data, such as accounts (operators log in on a Command Interface) and API keys | ADR-0010, ADR-0004 amended |
| D32 | 2026-11-26 | Can an admin change accounts and API keys during a run, taking effect at once? | Yes | this log |
| D33 | 2026-11-26 | (Owner) What account roles exist? | Two for now: Admin (creates, views, revokes API keys) and Spectator (cannot touch API keys). Otherwise identical | `GLOSSARY.md` |
| D34 | 2026-11-26 | Rename Spectator to Operator, since it can still request work? | Yes. "Spectator" stays free for a future watch-only role | `GLOSSARY.md` |
| D35 | 2026-11-26 | Does only an Admin manage accounts (create, remove, set role), with Operators changing only their own password? | Yes | `GLOSSARY.md` |
| D36 | 2026-11-26 | Is the first Admin created with a one-time setup command on Core's machine? | Yes. The TUI owns this command (D39) | this log |
| D37 | 2026-11-26 | (Owner) How does Core run? | In Docker, and every Plugin in Docker. Layout delegated: one Compose project, one container for Core and one per Plugin (working choice) | ADR-0012 |
| D38 | 2026-11-26 | (Owner) How is Core managed? | A TUI: install it with one command, then use it to install, start, update Core and pick which Plugins are installed and running | ADR-0012 |
| D39 | 2026-11-26 | Does the TUI manage only Core's machine (install, start, stop, update, Plugins, first Admin), with accounts and API keys managed by Admins through the Core API? | Yes, and the TUI also sets Core's and each Plugin's settings | `GLOSSARY.md` |
| D40 | 2026-11-26 | Do Core settings apply only on Core restart (new run), and a Plugin's settings on that Plugin's restart, mid-run? | Yes | this log |
| D41 | 2026-11-26 | What does the first shared picture hold? | Assets (position, status, contact), Tasks, Observations, geo features (not "places"), and Objects (files) from the start. Objects stay simple. Over IP they are supported; whether each Fieldlink carries them is unknown | `GLOSSARY.md` |
| D42 | 2026-11-26 | (Owner) Command vs Task? | A Command is a defined kind of work (move to). An Asset declares the Commands it supports. Sending a Command makes a Task: one use of that Command | `GLOSSARY.md` |
| D43 | 2026-11-26 | Where does state live? | Each thing holds its own state: a Task's state (in progress) is on the Task, an Asset's state (position) is on the Asset. The Asset still reports Task state (ADR-0006) | `GLOSSARY.md` |
| D44 | 2026-11-26 | Are Commands defined only in Protocol, with Assets declaring only from that list? | Yes | ADR-0013 |
| D45 | 2026-11-26 | Are a Task's states queued, running, done, failed, cancelled, with unknown only a display for out-of-contact? | Yes | this log |
| D46 | 2026-11-26 | Add pending (sent, not yet confirmed by the Asset) before queued? | Yes. States: pending, queued, running, done, failed, cancelled | this log |
| D47 | 2026-11-26 | Is an Asset refusing a Task recorded as failed with a reason, not a separate state? | Yes | this log |
| D48 | 2026-11-26 | Can any connected program (Command Interface, Plugin, or an Asset through its gateway) create, edit and delete geo features during a run, each change a new event? | Yes | this log |
| D49 | 2026-11-26 | Are Objects never edited, only added or deleted, with the log keeping that a deleted Object existed? | Yes | `GLOSSARY.md` |
| D50 | 2026-11-26 | Can Plugins also create Observations, linked to Objects, with the maker recorded? | Yes | `GLOSSARY.md` |
| D51 | 2026-11-26 | Are Observations never edited or deleted, with corrections made as new Observations? | Yes | `GLOSSARY.md` |
| D52 | 2026-11-26 | Must every connected program, and every Asset registering through a gateway, use exactly Core's Protocol version, refused otherwise? | Yes | ADR-0014 |
| D53 | 2026-11-26 | Same stack as atlas: TypeScript on Node, Protocol definitions as plain JSON? | Yes | ADR-0015 |
| D54 | 2026-11-26 | Is the Core API HTTPS for requests plus one WebSocket per program for live events? | Yes | ADR-0016 |
| D55 | 2026-11-26 | Are the first Commands move to, hold, return home, capture photo? | Move to, return home, takeoff, land. Not hold: a Command must be completable, and hold never completes | `GLOSSARY.md` |
| D56 | 2026-11-26 | Is capture photo a first Command? | No | this log |
| D57 | 2026-11-26 | Is stopping and waiting a pause (an Asset setting), not a Task, with the Asset holding and starting no Task while paused? | Yes | `GLOSSARY.md` |
| D58 | 2026-11-26 | While paused, does the in-progress Task stay running and continue on unpause, with no paused Task state? | Yes | this log |
| D59 | 2026-11-26 | Are Asset settings, like pause, defined only in Protocol, as Commands are? | Yes | ADR-0013 (amended), `GLOSSARY.md` |
| D60 | 2026-11-26 | Do Assets first report position (altitude, heading), battery, and Asset settings' values, each defined in Protocol? | Yes | this log |
| D61 | 2026-11-26 | (Owner) How big is Protocol, and who changes it? | Minimal, so it is easy to read, verify and review. Every Protocol change is run by the owner. Softened later: small is preferred, not required | `AGENTS.md` |
| D62 | 2026-11-26 | Add a CI check that comments on any PR touching Protocol, built with the first Protocol files? | Yes | this log |
| D63 | 2026-11-26 | Does a reconnecting program catch up by reading the event log from the last event it saw, within the run? | Yes | this log |
| D64 | 2026-11-26 | Within a run, does a returning Asset keep its Asset ID and Task queue? | Yes | `GLOSSARY.md` |
| D65 | 2026-11-26 | Does the gateway map radio identity to Asset ID, so Core never knows radio identities? | Yes | ADR-0017 |
| D66 | 2026-11-26 | Shared understanding reached; turn it into a spec? | Yes | Issue #1 |
| D67 | 2026-11-26 | Test seams: the Core API end to end (real Core, fake clients) and the Protocol validator? | Yes | Issue #1 |
| D68 | 2026-11-26 | Who owns Plugin installation and distribution? (Q26) | The TUI | ADR-0011 |
| D69 | 2026-11-26 | Which Fieldlinks carry Objects? (Q35) | Each Fieldlink defines its own file-transfer support | `GLOSSARY.md` |
| D70 | 2026-11-26 | Can an Observation exist without an Object? | Yes. The Object link is optional | `GLOSSARY.md` |
| D71 | 2026-11-26 | Code review found three Protocol gaps (Protocol-only Commands and settings, queue confirmation carries the applied order, Task record definitions). Approve? | Draft them first; the owner reviews the definitions before they land | this log |
| D72 | 2026-11-26 | Approve the Protocol draft (Protocol-only Commands and pause setting, Task, Task state report, cancel, queue change request, queue confirmation with the applied order)? | Yes. Also give move-to an optional altitude, and restrict declared report names to Protocol's report kinds | this log |
| D73 | 2026-11-26 | (Owner) Should every part be designed for low bandwidth? | No. Check whether a link really is low bandwidth first. Operator to Core and Core to gateway are IP and are not; only the field leg is | ADR-0018 |
| D74 | 2026-11-26 | (Owner) How does a Task queue reach the Asset? | Core sends the gateway the whole order it wants; the gateway's Fieldlink owns getting it to the Asset; the gateway reports the order the Asset holds. The picture shows the Asset's order with a pending marker while they differ | ADR-0019 |
| D75 | 2026-11-26 | Approve the queue Protocol change: replace queue change request and queue confirmation with one Task queue record (the whole order, both ways), and drop queued from the Task state report? | Yes | ADR-0019 |
| D76 | 2026-11-26 | A Task the Asset leaves out of its reported order: back to pending, or stay queued with only the difference shown? | Stay queued. Task state never moves backward | ADR-0019 |
| D77 | 2026-11-26 | An Operator's wanted order is out of date (a Task was added, started or finished meanwhile): refuse it, or apply it? | Apply it. Started or finished Tasks drop out; Tasks it left out keep their order at the end | this log |
| D78 | 2026-11-26 | Name the order Core wants, and the queue's marker while the Asset's order differs? | "Wanted order" in the glossary. The marker is "awaiting Asset" (`awaitingAsset`) | `GLOSSARY.md` |
| D79 | 2026-11-26 | (Owner) Bump the Protocol version for the queue change? | No. The system is in pre-development. The Protocol version is 0.0.1 and versioning starts with the first release. Until then Git holds the Protocol's history; bumping on every pre-development change would only add noise | ADR-0014 |
| D80 | 2026-11-26 | Log every queue report exactly as the gateway sent it, and accept the whole Task queue record from the gateway? | Yes. Core no longer edits the reported order; the view leaves out started or finished Tasks | ADR-0019 |
| D81 | 2026-11-26 | How does a client read the current shared picture without replaying the event log? | `/picture` returns the whole picture, and each kind gets its own endpoints: a list (such as `/objects`, `/geo-features`) and one item by ID. Clients call the Core API directly. Atlas Next has no planned shared SDK. | this log |
| D82 | 2026-11-26 | How does Core keep memory bounded during a run? | Disconnect a live-event client whose unsent backlog passes a limit; it reconnects and catches up from its cursor. Replay from disk only if memory pressure shows up | this log |
| D83 | 2026-11-26 | Will a Command Interface run in a browser? | Yes, at least one. Core needs a browser-friendly WebSocket handshake | this log |
| D84 | 2026-11-26 | Should an Asset description declare `contact` as a report kind? | No. The gateway's Fieldlink reports contact for every Asset (D20), so `contact` is removed from the declarable report kinds | this log |
| D85 | 2026-11-26 | (Owner) Keep the `CLAUDE.md` pointer and the "open a PR only when the owner asks" rule? | No. Claude reads `AGENTS.md` directly, so `CLAUDE.md` is removed (replaces the pointer in D1). The PR rule is dropped from `AGENTS.md` | `AGENTS.md` |
| D86 | 2026-11-26 | What does each per-kind list in D81 return? | An array of IDs. Clients fetch full records from the item endpoint or from `/picture`. Task queues use Asset IDs. | this log |
| D87 | 2026-11-26 | How does a browser open the event stream? | Call `POST /events/tickets` with `Authorization: Bearer <key>`, `x-atlas-session` and `atlas-protocol-version`. Open `/events?ticket=<ticket>` once within 30 seconds. Revoking the key invalidates tickets and disconnects sockets. Header authentication stays available | this log |
| D88 | 2026-11-27 | What does the gateway effort end in? | A spec issue for the gateway, the IP Fieldlink and Simulated Assets, handed off as ready-for-agent slices | this log |
| D89 | 2026-11-27 | Is a Simulated Asset an ordinary Asset to Core? | Yes. Core cannot tell it from a real one | `GLOSSARY.md` |
| D90 | 2026-11-27 | Are scripted Scenarios in scope? | Yes. Scenarios start several Simulated Assets from a file and script reports, Observations, Objects and more | `GLOSSARY.md` |
| D91 | 2026-11-27 | Is the IP Fieldlink the only Fieldlink in this effort? | Yes. Simulated Fieldlinks (such as a simulated Meshtastic) are out of this plan, but the design should not rule them out | this log |
| D92 | 2026-11-27 | Is a Command Interface out of this effort? | Yes. The end-to-end flow runs through the Core API | this log |
| D93 | 2026-11-27 | (Owner) How is the gateway installed and run? | An npm package with its own TUI, running as one long-running process | this log |
| D94 | 2026-11-27 | Rename the TUI to Core TUI and name the gateway's TUI Gateway TUI? | Yes | `GLOSSARY.md` |
| D95 | 2026-11-27 | Is the Gateway TUI the gateway process itself, with a headless mode for tests? | Yes | `GLOSSARY.md` |
| D96 | 2026-11-27 | Do Simulated Assets run in their own program, reaching the gateway through the IP Fieldlink, with nothing simulated inside the gateway? | Yes. It lives in its own root folder, for deep simulations, CI testing and trying the system out | `GLOSSARY.md` |
| D97 | 2026-11-27 | Does each Fieldlink own its wire, outside Protocol, with the IP Fieldlink using one WebSocket per Asset carrying Protocol records? | Yes. Fieldlinks get wide freedom: RF brings its own constraints, so no Fieldlink template should add more | this log |
| D98 | 2026-11-27 | Does the gateway keep its settings in one file, edited from the Gateway TUI and applied on restart? | Yes | this log |
| D99 | 2026-11-27 | How realistic is a Simulated Asset? | Straight-line movement at a set speed, linear battery drain, takeoff and land of fixed duration. No physics | this log |
| D100 | 2026-11-27 | Does the Simulator both join a running Core and gateway, and start throwaway ones for CI? | Yes | this log |
| D101 | 2026-11-27 | Is a Simulator TUI (pick, configure and run a Scenario) in this effort? | Yes. It need not be an npm package | this log |
| D102 | 2026-11-27 | Is the gateway-to-Fieldlink interface internal to the gateway, outside Protocol? | Yes. Its shape is open, including how much of the shared picture the gateway keeps locally for Fieldlinks | this log |
| D103 | 2026-11-27 | How do CI runs and Scenarios avoid handling API keys? | (Owner) An open Core setting that turns authentication off, for throwaway runs and other testing. Not a localhost bypass: Docker blurs what is local. Details open | this log |
| D104 | 2026-11-27 | Can a Scenario do anything a Simulated Asset or an Operator can, including sending Tasks and checking expectations? | Yes. Scenarios are not limited to a fixed list of faults | this log |
| D105 | 2026-11-27 | Are the Simulator, its TUI and Scenarios written in Python? | Yes | ADR-0020 |
| D106 | 2026-11-27 | What does the gateway keep for its Fieldlinks: a thin shim over the Core API, a full local picture, or state for its own Assets only? | State for its own Assets only: each one's Asset ID, wanted order, Tasks and Asset settings. Fieldlinks never touch the Core API | this log |
| D107 | 2026-11-27 | Who maps link identity to Asset ID? | The gateway. It registers the Asset with Core, keeps the map and saves it to disk for the run (ADR-0017) | `GLOSSARY.md` |
| D108 | 2026-11-27 | How does a Fieldlink report Asset contact? | It judges contact with its own tolerance and tells the gateway only when it changes (D20) | this log |
| D109 | 2026-11-27 | What does the gateway do while out of contact with Core? | (Owner) Not expected and not worth designing around. It holds unsent records in memory and sends them on reconnect. No limit, no drop policy, no status shown to Fieldlinks | this log |
| D110 | 2026-11-27 | How are Fieldlinks packaged? | As TypeScript modules inside the one gateway process, behind one small interface. Each gets its own section of the gateway settings file (D98) | this log |
| D111 | 2026-11-27 | How does work from Core reach a Fieldlink? | One push, "this Asset's state changed", carrying the Asset's whole state (wanted order, its Tasks, Asset settings) on every change, including cancels. The Fieldlink decides what crosses its link (ADR-0019) | this log |
| D112 | 2026-11-27 | What can a Fieldlink send the gateway? | Register an Asset (link identity and Asset description), reports, Task state reports, the order the Asset holds, Observations, contact changes, and an optional Object upload (D69). The gateway checks every Protocol record with the validator and returns the reasons if it is invalid | this log |
| D113 | 2026-11-27 | What does a Fieldlink give the Gateway TUI? | A short status line only. The Gateway TUI shows each Fieldlink's Assets and their contact from the gateway's own state | this log |
| D114 | 2026-11-27 | Do Fieldlinks ever see Asset IDs? | No. They address Assets only by link identity, and the gateway translates both ways. A returning Asset with the same link identity gets its old Asset ID back (D64) | `GLOSSARY.md` |
| D115 | 2026-11-27 | Who dials whom on the IP Fieldlink? | The Asset opens the WebSocket to the gateway. The IP Fieldlink listens on a host and port set in its section of the gateway settings file | this log |
| D116 | 2026-11-27 | What is an IP Asset's link identity? | A stable name the Asset picks and sends when it connects, unique per gateway. If a second socket presents an identity already connected, the newest wins and the old socket is closed | `GLOSSARY.md` |
| D117 | 2026-11-27 | Does an Asset behind a Fieldlink learn its Asset ID (D10 against D114)? | No. It knows only its link identity; the gateway holds the Asset ID for it. Refines D10 for every Asset behind a Fieldlink | `GLOSSARY.md` |
| D118 | 2026-11-27 | Is the IP Fieldlink authenticated? | One shared secret in the IP Fieldlink settings that every Asset presents when it connects. Empty turns it off, for tests and CI. Plain `ws` for now; TLS later | this log |
| D119 | 2026-11-27 | Where is an Asset's Protocol version checked? | The Asset sends it when it connects. The Fieldlink passes it in the register call (adds a version to D112), and the gateway refuses a mismatch with Core's version-mismatch message before calling Core. The IP Fieldlink then closes the socket | this log |
| D120 | 2026-11-27 | How does the IP Fieldlink judge contact? | In contact while the socket is open and the Asset answers WebSocket pings within a tolerance (default 10 seconds, set in the IP Fieldlink settings). Out of contact when the socket closes or a pong is missed. Changes only (D108) | this log |
| D121 | 2026-11-27 | Does issue #38 settle how Objects cross the IP Fieldlink? | Yes, since it is the same wire | this log |
| D122 | 2026-11-27 | What does an IP Fieldlink frame look like? | JSON `{ kind, record }`, where `record` is the Protocol record without `assetId` (D117); the gateway adds it back before validating. Asset to gateway: `hello` (link identity, secret, Protocol version, Asset description), `report`, `taskState`, `queue`, `observation`, `object`. Gateway to Asset: `welcome`, `state` (the whole Asset state, D111), `error`, `objectStored` | this log |
| D123 | 2026-11-27 | How does an IP Asset reconnect? | It sends the same `hello`. A known link identity gets its old Asset ID back (D114); a changed Asset description is refused (D11). After `welcome` the gateway sends the full `state` at once | this log |
| D124 | 2026-11-27 | How does the IP Fieldlink handle errors? | A failed `hello` (bad secret, version mismatch, invalid or changed description) gets an `error` with reasons, then the socket closes. An invalid record later gets an `error` with the validator's reasons and the socket stays open. Valid records get no ack | this log |
| D125 | 2026-11-27 | How do Objects cross the IP Fieldlink? | An `object` header `{ name, size, ref }`, then one binary frame with the file. The gateway replies `objectStored { ref, objectId }`, and the Asset may put that Object ID in a later Observation. No size limit beyond Core's | this log |
| D126 | 2026-11-27 | Does the IP Fieldlink send diffs of the Asset state? | No. The whole Asset state on every change (ADR-0018) | this log |
| D127 | 2026-11-27 | Can an IP Asset leave a run? | No. Assets never leave a run, so there is no deregister message. A closed socket, even closed on purpose, only means out of contact | this log |
| D128 | 2026-11-27 | What if an IP Asset sends a frame before `welcome`? | The IP Fieldlink replies with an `error` and closes the socket. `hello` always comes first | this log |
| D129 | 2026-11-27 | Shared understanding reached on the IP Fieldlink wire (issue #38)? | Yes | Issue #38 |
| D130 | 2026-11-27 | Adopt the Python stack from the issue #40 research: uv with a committed lockfile, Textual for the Simulator TUI, `jsonschema` with an explicit `Draft7Validator` read from `protocol/definitions/`, and ruff, pyright and pytest for checks? | Yes | `docs/research/python-in-the-repo.md` |
| D131 | 2026-11-27 | Python 3.14 or 3.15? | 3.14. Move to 3.15 once Textual supports it | `docs/research/python-in-the-repo.md` |
| D132 | 2026-11-27 | Do Python checks run inside `npm run check` or as a separate CI job? | Originally one combined command in CI. Superseded by D193 | `docs/research/python-in-the-repo.md` |
| D133 | 2026-11-27 | Does a missing uv skip or fail `npm run check`? | Skips locally, like the Compose test without Docker. CI verifies uv and never skips | `docs/research/python-in-the-repo.md` |
| D134 | 2026-11-27 | Is the Python formatter check (`ruff format --check`) on? | Yes | `docs/research/python-in-the-repo.md` |
| D135 | 2026-11-27 | Snapshot tests for the Simulator TUI now? | No. Pilot tests only for now | `docs/research/python-in-the-repo.md` |
| D136 | 2026-11-27 | What does the open Core setting (D103) turn off: API keys only, or account logins too? | Both. In an open run nothing needs credentials | ADR-0022 |
| D137 | 2026-11-27 | How is an open run set? | One Core setting, `open`, in Core's settings file, set from the Core TUI and applied on restart (D40). The Simulator writes the same setting for throwaway Cores. No flag or environment variable | ADR-0022 |
| D138 | 2026-11-27 | How is an open run flagged? | Core warns at startup, the Core TUI shows OPEN wherever it shows Core's status, and the event log records it (D142) | this log |
| D139 | 2026-11-27 | Does the open setting need an ADR? | Yes, a short ADR linked from ADR-0009 and ADR-0011 | ADR-0022 |
| D140 | 2026-11-27 | Who is an Admin in an open run? | Every caller | ADR-0022 |
| D141 | 2026-11-27 | What happens to stored accounts and API keys in an open run? | They stay on disk and are ignored. Admin changes made in an open run save as usual | this log |
| D142 | 2026-11-27 | (Protocol change) How does the event log record an open run? | A new record `{ type: "openRun" }`, the first event of an open run. Closed runs have none | this log |
| D143 | 2026-11-27 | (Owner) May an API key identify which program a call comes from? | No. Keys may be reused and are for security only. Today Core uses the key as the gateway's identity, which has to change | ADR-0021 |
| D144 | 2026-11-27 | How does a gateway identify itself, now that keys do not (D143)? | With the gateway ID Core gives it at gateway registration. The gateway sends it on every later call, saves it to disk for the run, and presents it again after a restart to keep its Assets | ADR-0021 |
| D145 | 2026-11-27 | (Core API change) Does gateway identity by gateway ID apply to every run, not only open ones? | Yes. API keys only decide whether a caller may connect | ADR-0021 |
| D146 | 2026-11-27 | Is gateway identity its own issue, outside #35? | Yes. It fixes existing Core, and #36 depends on it | this log |
| D147 | 2026-11-27 | How does a gateway send its gateway ID? | In an `Atlas-Gateway-Id` header on every gateway call, including the live-event WebSocket. Command Interfaces, Plugins and Operator Scenarios send none | ADR-0021 |
| D148 | 2026-11-27 | What if a gateway presents a gateway ID Core does not know? | Core replies "unknown gateway". The gateway registers again for a new ID, then its Assets register again (D7) | ADR-0021 |
| D149 | 2026-11-27 | What if two gateways send the same gateway ID? | Core does not check. The same ID is the same gateway; copying a gateway's saved files is a setup mistake | ADR-0021 |
| D150 | 2026-11-27 | Does "API keys never identify callers" get its own ADR? | Yes, separate from the open-run ADR | ADR-0021 |
| D151 | 2026-11-27 | Is a Scenario one async Python function that reads top to bottom like a timeline? | Yes | this log |
| D152 | 2026-11-27 | Do Simulated Assets run the D99 behavior by default, with a Scenario able to replace or wrap it per Command? | Yes | this log |
| D153 | 2026-11-27 | Do Scenarios run in real time? | Yes, for now. CI Scenarios stay short. Faster-than-real time for larger CI runs is left open | this log |
| D154 | 2026-11-27 | Does the first failed expectation stop the Scenario and fail the run? | Yes | this log |
| D155 | 2026-11-27 | Are a Scenario's settings its function parameters with defaults, shown by the Simulator TUI? | Yes | this log |
| D156 | 2026-11-27 | Do expectations check only what Core shows, through the Core API? | Yes. They never read a Simulated Asset's own state | this log |
| D157 | 2026-11-27 | Does a Scenario say whether it joins a live Core and gateway or starts throwaway ones (D100)? | No. Whoever runs it picks, from the Simulator TUI or a command-line option | this log |
| D158 | 2026-11-27 | (Owner) One general Simulated Asset, or Simulated Asset types? | Types, such as a drone and a rover that move differently | this log |
| D159 | 2026-11-27 | What does a Simulated Asset do while quiet? | Only its link is lost. It keeps running its Task, and Core sees where it got to once it is back in contact | this log |
| D160 | 2026-11-27 | Do built-in Simulated Assets obey pause? | Yes, as Protocol defines it | this log |
| D161 | 2026-11-27 | Several gateways in one Scenario? | One for now. The Scenario API leaves room for more | this log |
| D162 | 2026-11-27 | Does a Simulated Asset type set how the Asset moves and runs each Command, plus its default Asset description? | Yes | this log |
| D163 | 2026-11-27 | (Owner, Protocol change) Does Core know an Asset's type? | Yes. Core stores it, and Command Interfaces treat and display Assets by type | this log |
| D164 | 2026-11-27 | (Owner) Is the list of Asset types open? | No. One fixed list that Core uses, and the Simulator uses exactly the same list. A Scenario cannot add a type | this log |
| D165 | 2026-11-27 | (Owner) Which Asset types come first? | Quadcopter, fixed wing, rover and sensor | this log |
| D166 | 2026-11-27 | (Protocol change) Where does an Asset's type go? | A required `type` in the Asset description, one of `quadcopter`, `fixed-wing`, `rover` or `sensor`, fixed for the run (D11). More types come later, each a Protocol change | this log |
| D167 | 2026-11-27 | Does an Asset's type limit its Asset description? | No. The type is a label; the description still says which Commands and reports the Asset has | this log |
| D168 | 2026-11-27 | How do the simulated fixed wing and sensor behave? | A fixed wing flies faster, cannot hover, and circles at its destination and while paused. A sensor never moves, takes no Commands, and reports position, battery and Observations | this log |
| D169 | 2026-11-27 | Is Asset type its own issue, outside #35? | Yes. It changes Protocol and existing Core; the Simulator uses it | this log |
| D170 | 2026-11-27 | Which Scenarios run in CI? | Originally selected case by case. Superseded by D194 | this log |
| D171 | 2026-11-27 | What is the gateway's npm package called, and how is it published? | Not decided now. Settled when the package is built | this log |
| D172 | 2026-11-27 | Which Simulator TUI direction (issue #42)? | C, live board: Scenarios as a table, and a running Scenario leads with an Asset table of what Core shows, then expectations and the log | this log |
| D173 | 2026-11-27 | How is the gateway spec cut? | Thin end-to-end slices, as in issue #1: open Core setting, walking skeleton (headless gateway, IP Fieldlink, one Python quadcopter), reports, contact, Tasks, Observations and Objects, refusals, Scenario runner, Simulated Asset types, Gateway TUI, Simulator TUI. Issues #46 and #48 come before the skeleton | this log |
| D174 | 2026-11-27 | Which Gateway TUI direction (issue #39)? | (Owner) C, tabs: Overview, Assets, Settings and Log, with tabs added or removed as needed. The Overview must show enough (Core link, Fieldlinks, recent events) that nothing important hides behind a keypress | this log |
| D175 | 2026-11-27 | Shared understanding reached on map #35; spec filed? | Yes. Spec #51, slices #52 to #62, prerequisites #46 and #48 | Issue #51 |
| D176 | 2026-11-27 | How do we distinguish specs from tickets in GitHub? | Label specification issues `spec` and concrete work items `ticket`, including existing open issues | [Issue tracker](agents/issue-tracker.md) |
| D177 | 2026-11-27 | What can a gateway replay after losing a Core reply? | Within a run, Core returns the original result for the latest accepted queued write per gateway and retains each Asset registration receipt for the run. | [ADR-0023](adr/0023-bounded-gateway-write-replay.md) |
| D178 | 2026-11-27 | What are the layers called? | (Owner) The operational layer is Atlas at deployment scale: Command Interface, Core, gateways, Plugins and the IP links between them. Strategic is the scale above Atlas. Tactical is unchanged. Replaces the name "strategic layer" from D21 | `GLOSSARY.md` |
| D179 | 2026-11-28 | Does Core ship a shared TypeScript client for the Core API? | (Owner) No. D81 stands: clients call the Core API directly. Open to reevaluating later | this log |
| D180 | 2026-11-28 | Can a caller choose, on its one WebSocket, between the shared picture as live records and the raw event log? | Yes. The Picture stream for watching; the event log stream, with its cursor (D63), for evidence and replay | `GLOSSARY.md`, [ADR-0024](adr/0024-core-serves-the-shared-picture-as-a-live-stream.md) |
| D181 | 2026-11-28 | How does a Picture stream client catch up after reconnecting? | It gets a fresh whole picture as the first frame of every connection, then changes. No cursor | this log |
| D182 | 2026-11-28 | Does the Picture stream always match what `/picture` would show? | Yes. A change from a derived cause, such as a gateway going out of contact, pushes every record it changes | this log |
| D183 | 2026-11-28 | Who gets the whole picture? | Operators, Plugins and Operator Scenarios. Gateways need only their own Assets; extra data to gateways is acceptable | this log |
| D184 | 2026-11-28 | Does every Core API error reply share one shape? | Yes: `{ error, reasons? }` for every non-2xx reply | this log |
| D185 | 2026-11-28 | Do Simulator expectations wait on the Picture stream instead of polling `/picture`? | Yes. D156 holds: they check only what Core shows | this log |
| D186 | 2026-11-28 | Inside the gateway, what does its Core link own? | Gateway ID, run recovery, write replay, re-registering Assets and their state from Core. The gateway keeps the link identity map and contact. The Fieldlink seam is unchanged for now | this log |
| D187 | 2026-11-28 | How does this work ship? | One spec issue, then tickets landed in order as PRs | this log |
| D188 | 2026-11-28 | Does the shared picture show a requested Asset setting the Asset has not confirmed? | Yes. It shows the requested value, marked awaiting Asset until the Asset reports it, as with the wanted order (ADR-0006) | `GLOSSARY.md` |
| D189 | 2026-11-28 | Do gateways use the Picture stream, filtered to their own Assets, replacing the gateway-only Asset state frames? | Yes. D106 holds: the gateway keeps state for its own Assets only | this log |
| D190 | 2026-11-28 | What happens to a Picture stream client that falls too far behind? | Core disconnects it, as in D82; it reconnects to a fresh picture (D181) | this log |
| D191 | 2026-11-28 | Which tickets, in order? | Core: Picture stream, one error shape, pending settings. Gateway: Core link module on the Picture stream. Simulator: expectations and TUI on the Picture stream | this log |
| D192 | 2026-11-28 | How do clients select the Picture stream and identify its frames? | Connect to `/events?stream=picture`. The snapshot has `type: "picture"`. Updates have `type: "pictureChange"` and contain `changed` records and `removed` IDs. | [ADR-0024](adr/0024-core-serves-the-shared-picture-as-a-live-stream.md) |
| D193 | 2026-11-28 | How do the full checks run? | Every push and PR runs the Node and Python jobs in parallel. Locally, `npm run check` runs both. Aim for a normal PR run under three minutes. Five minutes is a signal to investigate. Keep full coverage | [#88](https://github.com/atlas-field-systems/atlas-next/issues/88) |
| D194 | 2026-11-28 | How does CI account for new Scenarios? | Each Scenario has an automated test or an explicit exploratory designation. Keep automated Scenarios short (D153) | [#88](https://github.com/atlas-field-systems/atlas-next/issues/88) |
| D195 | 2026-11-29 | Does an Observation carry the raw measurement (bearing, range, point or area, each with its error), not a shape worked out at the edge? | (Owner) Yes. Any shape, such as a polygon, is built from the raw measurement. The supported Observation types and their fields are settled one by one | `GLOSSARY.md` |
| D196 | 2026-11-29 | Is a Track separate from an Observation? | (Owner) Yes. Data fusion takes in Observations and other data and puts out Tracks. For now, Observations are the only Asset-made data it takes in | `GLOSSARY.md` |
| D197 | 2026-11-29 | Who builds Tracks? | (Owner) A data fusion module inside Core, not a Plugin. Fusion modules can be swapped, plugin-like, since fusion is core functionality | `GLOSSARY.md`, [ADR-0025](adr/0025-data-fusion-is-a-separate-package-core-runs.md) |
| D198 | 2026-11-29 | Does every Observation carry when it was observed, set by the observer and separate from when Core received it? | Yes, required | this log |
| D199 | 2026-11-29 | What is altitude in Protocol measured from? | The WGS84 ellipsoid, everywhere | this log |
| D200 | 2026-11-29 | What does every ± error in Protocol mean? | A 95% bound: the truth lies inside it 95% of the time | this log |
| D201 | 2026-11-29 | Does an Observation say what was seen, from a Protocol list? | (Owner) Optional. Camera Observations carry it; radio frequency ones do not. Replaced by D214 | this log |
| D202 | 2026-11-29 | Is an Observation type set by what was measured (its geometry), not by which sensor measured it? | (Owner) Yes. The Observation still says what kind of thing was detected: an RF transmission at a bearing is very different from a person seen at that bearing | this log |
| D203 | 2026-11-29 | Which Observation types are supported? | Point, Bearing, Bearing + range, Range only, Area. Fields for each are settled type by type | `GLOSSARY.md` |
| D204 | 2026-11-29 | Are Tracks shared picture records, in the event log and on the Picture stream? | Yes | this log |
| D205 | 2026-11-29 | How many fusion modules run, and how is one chosen? | (Owner) Exactly one per run, chosen in Core settings, swapped only on a Core restart (D40) | this log |
| D206 | 2026-11-29 | Who creates or changes Tracks? | Only the data fusion module, for now | this log |
| D207 | 2026-11-29 | What does fusion take in besides Observations? | Asset positions and terrain. Nothing else for now | this log |
| D208 | 2026-11-29 | Does each Track list the Observations it was built from? | (Owner) Yes. There must be a clear paper trail | this log |
| D209 | 2026-11-29 | Is fusion its own top-level package, like `protocol/`, that Core runs in its process? | (Owner) Yes. Kept separate from Core, still not a Plugin. Settles Q210 | [ADR-0025](adr/0025-data-fusion-is-a-separate-package-core-runs.md) |
| D210 | 2026-11-29 | Does a fusion module see only plain inputs (Observations, Asset positions, terrain lookups, the time) and return only Track changes, with no network, Core API or event log access? | Yes | ADR-0025 |
| D211 | 2026-11-29 | Is fusion deterministic: same inputs, order and clock give the same Tracks? | (Owner) Yes | ADR-0025 |
| D212 | 2026-11-29 | Is the fusion system, including its harness and evaluations, built now? | (Owner) No. Deferred. The current work is the Observation system. The harness will do what a data fusion evaluation is expected to do | this log |
| D213 | 2026-11-29 | Which language are fusion modules written in? | TypeScript in Core's process for v1. The seam is plain data, so a separate-process module in another language stays possible | ADR-0025 |
| D214 | 2026-11-29 | Must every Observation say what was detected? | (Owner) Yes, required, from a Protocol list covering emissions and physical things, such as `rf-emission`, `person`, `vehicle`, `aircraft`, `vessel`, `unknown`. Replaces D201 | `GLOSSARY.md` |
| D215 | 2026-11-29 | Is an API-mirroring source its own concept, not an Object? | (Owner) Yes: a Data feed. Objects stay files that are never edited (D49). Data feeds are designed later | `GLOSSARY.md` |
| D216 | 2026-11-29 | Where does fusion's terrain come from? | The fusion seam offers terrain height at a point. v1 answers it from a local elevation file; Data feeds plug in behind the same call later. Settles Q209 | ADR-0025 |
| D217 | 2026-11-29 | What is v1's list of what was detected? | `rf-emission`, `person`, `vehicle`, `aircraft`, `vessel`, `unknown`. More come through Protocol changes | this log |
| D218 | 2026-11-29 | Is an Observation's free-text description optional now that "what" is required? | Yes | this log |
| D219 | 2026-11-29 | Does an Observation say which kind of sensor made it? | (Owner) Yes, add it | this log |
| D220 | 2026-11-29 | Does an Observation carry a confidence that the detection is real? | Yes, optional, 0 to 1, separate from position error | this log |
| D221 | 2026-11-29 | What shape is a Point's horizontal error? | (Owner) A circle or an ellipse, in metres, as a 95% bound (D200) | this log |
| D222 | 2026-11-29 | Is a Point's altitude optional? | Yes. When given, a vertical error in metres is required with it | this log |
| D223 | 2026-11-29 | Does a Point carry velocity in v1? | No. Add it when fusion needs it | this log |
| D224 | 2026-11-29 | Which sensor kinds can an Observation name? | Required, one of `camera`, `thermal`, `radar`, `rf`, `acoustic`, `lidar`, `human` (a person by eye), `other` | this log |
| D225 | 2026-11-29 | Does an Observation that depends on where the observer was carry that position itself? | (Owner) Yes. Bearing and the other observer-relative types embed the observer's lat, lon and altitude at the moment observed, each with a required error | this log |
| D226 | 2026-11-29 | What is azimuth measured from? | Degrees clockwise from true north. An Asset with a magnetic compass converts before sending | this log |
| D227 | 2026-11-29 | Is a Bearing's elevation angle optional? | Yes. When given, its error is required, as with Point altitude (D222) | this log |
| D228 | 2026-11-29 | Is there a separate "on the ground" flag? | No. Fusion works out ground, water or air from what was detected | this log |
| D229 | 2026-11-29 | Is an Observation one moment, or one record updated as the thing moves? | One moment, never edited (D51). An Asset following something sends a new Observation each time, all carrying the same optional thread ID, unique per Asset per run. Joining different Assets' threads is fusion's job | `GLOSSARY.md` |
| D230 | 2026-11-29 | What does a Bearing + range carry? | Everything a Bearing carries, plus range in metres with a required error | this log |
| D231 | 2026-11-29 | What does a Range only carry? | The observer's position with errors (D225) and range in metres with a required error. No direction | this log |
| D232 | 2026-11-29 | What is an Area? | One polygon of 3 or more lat/lon corners, meaning the thing is inside it 95% of the time (D200). No separate error | this log |
| D233 | 2026-11-29 | Does an Area have altitude? | Optional bottom and top altitude on the WGS84 ellipsoid (D199) | this log |
| D234 | 2026-11-29 | Can an Area have holes or several pieces? | No. Several areas are several Observations | this log |
| D235 | 2026-11-29 | What does the shared picture hold of Observations? | The latest Observation of each thread, plus every unthreaded Observation. A thread's full history comes from a Core API call; the event log keeps everything | this log |
| D236 | 2026-11-29 | Does Core limit how often Observations are sent? | No. The Asset and its Fieldlink decide (ADR-0018) | this log |
| D237 | 2026-11-29 | Can Plugins send every Observation type? | Yes, under the same rules, including the observer's position for observer-relative types (D225) | this log |
| D238 | 2026-11-29 | Does this work include Simulator sensors for every Observation type? | Yes, with Scenarios checking each type end to end through Core | this log |
| D239 | 2026-11-29 | How does the Observation types work ship? | One spec issue, then tickets landed in order as PRs: Protocol records, Core storage and picture, thread history call, Simulator sensors and Scenarios | this log |
| D240 | 2026-11-29 | How are Observation measurements and their times encoded? | The owner approved the five measurement forms in the #94 draft. The observer supplies observedAt as a UTC ISO string with millisecond precision, matching Core event timestamps. | #94 |
| D241 | 2026-11-29 | Does #93 reject inverted ellipse axes, inverted altitude bands or self-crossing Areas? | Keep the approved schema for #93. Defer stricter geometry rules and the date-line and pole conventions they would require. | owner review of #93 |
| D242 | 2026-11-29 | How do observer-relative measurements encode position error? | The observer carries latitude and longitude plus the same horizontal error circle or ellipse as a Point, in metres. Observer altitude and vertical error in metres are required. Supersedes the per-coordinate errors in D225. | owner review of #99 |
| D243 | 2026-11-29 | How is Observation thread history addressed? | Limit thread IDs to 128 characters. Use one lookup by maker and thread ID. Land #94 through #97 together in #99 and close the tickets on merge. | owner review of #99 |
| D244 | 2026-11-29 | What is the layer from a gateway through its Fieldlinks to its Assets called? | (Owner) The edge layer. Replaces "tactical layer" from D21 and D178. Operational and strategic keep their names | `GLOSSARY.md`, ADR-0018 |
| D245 | 2026-11-29 | How do the docs describe what Atlas is? | (Owner) "Atlas is civilian field-coordination software. One person in a field watches drones, rovers and sensors in one shared picture and sends them work." No list of missions | `AGENTS.md`, `GLOSSARY.md` |
| D246 | 2026-11-29 | Does the Command Interface keep SIDC Kit symbols? | (Owner) Yes, unchanged. NATO map symbology is widely used by civilian organizations | this log |
| D247 | 2026-11-28 | What visual style does the v1 Command Interface use? | (Owner) Matte graphite panels, muted topographic terrain, warm-white selection, amber only for attention. The thread mockup is the reference | #90 |
| D248 | 2026-11-29 | How does the map show a selected or hovered Asset? | (Owner) Corner marks: brackets when selected, a short underline on hover. The silhouette outline was tried beside it and removed. No Settings choice | this log |
| D249 | 2026-11-29 | How does an operator send an Asset somewhere from the map? | (Owner) Ridgeline's context menu with one **Move To** action. It starts movement on an empty queue and appends to the end otherwise. Shift-right-click places directly | #90 |
| D250 | 2026-11-29 | Can a saved waypoint be dragged or edited? | (Owner) No. Saved coordinates and altitude are read-only. Waiting Tasks can be reordered or cancelled. To change a destination, cancel and issue a new Move To | #90 |
| D251 | 2026-11-29 | Does a Geo feature carry a name? | (Owner) Yes, optional, shared with everyone in the Run. Core stores it with the geometry. Protocol change | `GLOSSARY.md`, `protocol/definitions/map/geo-feature.json` |
| D252 | 2026-11-29 | How is the v1 Command Interface finished? | (Owner) In one pass against Core, with no simulator-only stand-ins. Asset commands and settings, including Pause and Resume, go through Core. Replaces the earlier "visuals first, no backend" direction | #109 |
| D253 | 2026-11-29 | Can an Asset report where its camera points? | (Owner) Yes. An optional camera Report: optical bearing clockwise from true north, elevation from horizontal (positive up), horizontal and vertical field of view. Protocol change | `GLOSSARY.md`, `protocol/definitions/reports/camera.json` |
| D254 | 2026-11-29 | Are 3D terrain and 3D aircraft on by default? | (Owner) Yes. Live camera coverage uses a per-Asset maximum range and has its own terrain visibility setting | this log |
| D255 | 2026-11-29 | What altitude does the map draw airborne things at? | (Proposed, agent) Protocol altitudes stay WGS84 ellipsoid metres (D199). The interface converts them to the terrain's vertical reference for display only | this log |
| D256 | 2026-11-29 | How are Observations shown on the map? | (Owner) As selectable detections with their own markers, drawn from the measurement type whatever the sensor. Bearing + range at the reported point, Area inside the polygon, Range only at the ring centre, Bearing only at the observer. Selected bearings draw lines from the observer to the ground sector and stop at terrain | #90 |
| D257 | 2026-11-29 | Does the map draw observer-position uncertainty? | (Owner) No. Only bearing, elevation and range uncertainty are drawn. The Protocol still carries observer error (D242) | this log |
| D258 | 2026-11-29 | How long is a Bearing guide with no range? | (Owner) Open-ended, with no fixed display length. It spans a fixed width on screen and extends across the view on hover or selection. Replaces the 180 m display length in #90. Elevation stays optional (D227) | #90 |
| D259 | 2026-11-29 | Which Ridgeline drawing tools does the Command Interface offer? | (Owner) All of them: point, line, area, circle, rectangle and arrow, with snapping, undo and redo, and live measurements. Core saves ordinary point, line and area geometry, so no Protocol change | this log |
| D260 | 2026-11-30 | Is a Bearing + range or Range only `range` the straight-line distance or the distance over the ground? | (Owner) Straight-line. From a UAV in the air pointing down, it is the distance along the line of sight to the target. Until Core works out the area (D262, #115), the map uses the elevation angle when reported and otherwise treats range as ground distance | `GLOSSARY.md` |
| D261 | 2026-11-30 | Does the map draw vertical uncertainty? | (Owner) Yes. Vertical error changes where on the ground the thing could be: someone on a hillside at an altitude ± 5 ft could be that far up or down the slope. Elevation, range and observer altitude errors widen range sectors and rings. Point altitude error and Area altitude bands also narrow the ground area to the terrain inside the band | this log |
| D262 | 2026-11-30 | Who works out the ground area where an Observation's thing could be: each client, or Core? | (Owner) Core, once, from the measurement, its errors and terrain, served beside the raw Observation. Clients only draw it. Fusion can reuse it. The Command Interface's own ground-range calculation stays as a stopgap; its unfinished terrain clipping was dropped | ADR-0026, #115 |
| D263 | 2026-11-30 | Where do clients get map data such as tiles and terrain? | (Owner, direction) Core will serve them, including what Ridgeline maps with, so every client and fusion use the same tiles and terrain. Not yet specified | this log |
| D264 | 2026-11-30 | Can a field deployment count on the internet? | (Owner) Usually yes. Core runs on an offsite server, gateways in the field and the Command Interface on Cloudflare, all linked over IP. Atlas must still work with no wider internet when gateway, Core and Command Interface run on one box | #116 |
| D265 | 2026-11-30 | How does Core get map data for places without internet? | (Owner) Two ways. Core caches data it fetches automatically. Before going out, an operator can also tell Core the operating area (a point and a box around it) so it fetches that area ahead of time. This covers map data, terrain and future data. How the operator tells Core is open | #116 |
| D266 | 2026-11-30 | How many operating areas does Core prepare at once? | (Owner) One, for now | #116 |
| D267 | 2026-11-30 | What formats does Core serve map data in? | (Owner) Standard, non-proprietary formats that mirror what the source already uses. Two kinds of source: APIs Core mirrors, and datasets that are only downloadable, such as terrain published by states. Downloadable datasets are fetched by hand for now | #116 |
| D268 | 2026-11-30 | Does Core's map data cache survive between Runs? | (Owner) Yes. It has a size limit and drops the least-used data first, but never the prepared operating area | #116 |
| D269 | 2026-11-30 | How does an operator tell Core the operating area? | (Owner) Through an Admin-only call, kept clearly apart from operational calls. The Command Interface offers a control on top of it; the TUI may use it later | #116 |
| D270 | 2026-11-30 | What shape is the operating area? | (Owner) A centre point and a size, such as 10 square miles, which Core stores as a box | #116 |
| D271 | 2026-11-30 | Which sources does Core mirror first, and who serves them? | (Owner) OpenFreeMap vector tiles and Mapterhorn terrain tiles, replacing the browser's direct fetches. Core answers "height at this point" from the same terrain. Core serves this itself rather than through Plugins, so every part of Atlas can rely on the data being there | ADR-0027 |
| D272 | 2026-11-30 | Where does the geoid live? | (Owner) In Core. Core holds the EGM2008 grid and serves it; the Command Interface stops fetching it from cdn.proj.org | #116 |
| D273 | 2026-11-30 | What map data does Core hold outside the operating area? | (Owner) A low- to medium-resolution tile set of the whole world, always, so the operating area sits inside a complete map | #116 |
| D274 | 2026-11-30 | Does Data feed cover datasets that are only downloadable? | (Owner) Yes. A Data feed is either an API Core mirrors or a dataset fetched by hand, such as state terrain. Neither is an Object | `GLOSSARY.md` |
| D275 | 2026-11-30 | How does the world layer get onto Core? | (Owner) Core downloads it on its first start with internet. For a box that has never been online, an Admin copies the same files in by hand. It is not built into the Docker image | #116 |
| D276 | 2026-11-30 | How detailed is the world layer? | (Owner) Regional, to about zoom 6. Can be raised later | #116 |
| D277 | 2026-11-30 | How detailed is the operating area? | (Owner) Every zoom level each source offers. Core keeps fetching deeper zooms until the source has none | #116 |
| D278 | 2026-11-30 | How does an Admin give Core a downloaded dataset? | (Owner) By putting the file in a folder on the Core machine that Core watches. Upload through the Admin API may come later | #116 |
| D279 | 2026-11-30 | Which terrain wins where sources overlap? | (Owner) The finest resolution, everywhere: the map, "height at this point" and Observation areas | #116 |
| D280 | 2026-11-30 | What does the map show offline outside the cached data? | (Owner) It falls back to the world layer quietly, with no banner | #116 |
| D281 | 2026-11-30 | Who can read map data? | (Owner) Anyone with the usual login or API key: Operators, the Command Interface and Plugins. Only Admins change the operating area or the cache | #116 |
| D282 | 2026-11-30 | Is "height at this point" open to clients and Plugins? | (Owner) Yes, as a public Core call, the same answer fusion and Observation areas use | #116 |
| D283 | 2026-11-30 | Can an Admin move the operating area mid-Run? | (Owner) Yes, at any time. Core fetches the new area; the old area's data stays cached but can be dropped like any other | #116 |
| D284 | 2026-11-30 | Who sees the operating area in the Command Interface? | (Owner) Admins see fetch progress on the Admin side. Everyone can show the area's outline on the map with a layer toggle, off by default | #116 |
| D285 | 2026-11-30 | Does Core serve the map's fonts and icons? | (Owner) Yes, always kept, like the world layer | #116 |
| D286 | 2026-11-30 | How big is Core's map data cache? | (Owner) A Core setting, 20 GB by default | #116 |
| D287 | 2026-11-30 | Does Core follow OpenFreeMap's terms for offline downloads? | (Owner) Yes, as long as the rule-following design is no more complex than one that ignores them. Prepare area is Admin-started and stays within each download's limits (3,000 tiles, 50 MB, 4 parallel requests, its own User-Agent). The world layer comes from OpenFreeMap's planet file. The automatic cache fetches only tiles a viewer asks for | #116 |
| D288 | 2026-11-30 | Where are map data credits shown? | (Owner) In the Command Interface as a small credit, such as MapLibre's corner control. Never drawn into the map itself. Core serves the credit text with the data | #116 |
| D289 | 2026-11-30 | How is "Spec: Core serves map data" sliced? | (Owner) Six slices: Protocol endpoints (owner approval first); world layer, fonts and icons from Core; automatic cache; height at this point and geoid; operating area; downloaded datasets | #116 |
| D290 | 2026-11-30 | What reference does "height at this point" answer in? | (Owner) WGS84 ellipsoid metres, like every Protocol altitude (D199). Clients convert with the geoid Core serves | #119 |
| D291 | 2026-11-30 | Does the height call take one point or many? | (Owner) A list of points; one point is a list of one | #119 |
| D292 | 2026-11-30 | Does each height say where it came from? | (Owner) Yes: its source and resolution in metres | #119 |
| D293 | 2026-11-30 | How are Admin calls kept apart? | (Owner) All under `/admin/`: the operating area, and accounts and API keys move there too. Protocol change | #119 |
| D294 | 2026-11-30 | How do clients find Core's map data? | (Owner) Core serves one ready MapLibre style, with standard tile URLs and the credits inside it. No Atlas-specific map formats | #119 |
| D295 | 2026-11-30 | What shape does the operating area take in the Protocol? | (Owner) A centre point and one side length in metres; always a square. The Command Interface may show miles. Refines D270 | #119 |
| D296 | 2026-11-30 | How do clients learn the operating area changed? | (Owner) By asking: when the outline toggle turns on, and repeatedly while an Admin's progress view is open. Not pushed live | #119 |
| D297 | 2026-11-30 | Do Admins get cache controls in v1? | (Owner) No. The size setting and least-used dropping are enough | #121 |
| D298 | 2026-11-30 | May the agent merge the map data work without asking each time? | (Owner) Yes, for #119 to #124 and the map data docs: once required checks pass and review bots have nothing actionable on the latest commit. Protocol changes still need owner approval first; anything that departs from the spec goes back to the owner | this log |
| D299 | 2026-11-30 | Where does an Admin set the operating area in the Command Interface? | (Owner) In an Admin panel opened from an Admin-only rail icon (mock C). The Admin places the area by clicking the map and sees the square there. Setting an area is optional; its only purpose is preparing to go offline, so Core starts with none | #123 |
| D300 | 2026-11-30 | Does Core refresh old cached map data? | (Owner) Yes, when online it re-fetches tiles older than 30 days, keeping the old copy until the new one arrives. Nothing is deleted for age and there is no Admin button. Low priority; keep it simple | #121 |
| D301 | 2026-12-01 | What are the map data Protocol shapes? | (Owner) As posted on #119: map data under `/map/` (style, vector and terrain tiles, fonts, sprites, geoid, heights, a public operating area read); Admin calls under `/admin/` (set, clear and read progress of the operating area; accounts and API keys move there). One merged terrain source serves the finest terrain. Protocol 0.0.2 | #119 |
| D302 | 2026-12-01 | Mapterhorn mixes vertical datums without converting them. How does Core answer heights from it? | (Owner) Keep Mapterhorn for both the map and heights (D271), treat it as EGM2008 like its Copernicus base, and document the regional bias (about a metre in examples). Downloaded datasets converted to EGM2008 give exact heights where an Admin adds them | #122 |
| D303 | 2026-12-01 | Which devices does the Command Interface support? | (Owner) Laptops only. Remove the phone layout and direct mobile visitors to open Atlas on a laptop | this log |
| D304 | 2026-12-01 | How far should the laptop notice go in identifying tablets? | (Owner) Keep browser-based detection. Firefox on Android can open the laptop layout when requesting the desktop site with a mouse attached | #127 |
| D305 | 2026-12-01 | What shape does Core's Observation ground area take, and is it stored in the event log? | (Owner, Protocol change) Optional `area` field (`Polygon` or `MultiPolygon` GeoJSON in WGS84 lon/lat) served beside `payload` on Observation records in `/picture`, `/observations/:id` and thread history; omitted only when no ground area exists. Derived by Core and not stored in the raw event log | #115 |
| D306 | 2026-12-01 | What ground area does Core return for a Bearing with no range? | (Owner) An area stopping where the line of sight meets terrain, capped at a fixed 50 km maximum distance if it does not hit terrain | #115 |
| D307 | 2026-12-01 | When does Core compute an Observation's ground area? | (Owner) Once on ingest only. Core does not recompute areas if finer terrain arrives later | #115 |
| D308 | 2026-12-01 | What does Core do for an Observation's ground area when terrain is unavailable? | (Owner) Fall back to a flat-ground area without terrain clipping | #115 |
| D309 | 2026-12-01 | Does Core's Observation ground area include observer horizontal position error? | (Owner) Yes (D242). Supersedes D257's stopgap omission in the Command Interface | #115 |
| D310 | 2026-12-02 | Does Protocol validation reject Observation ground area rings that revisit a vertex? | (Owner) No. The Protocol stays as is; Core's exhaustive grid test keeps Core's own rings simple | #134 |
| D311 | 2026-12-02 | May a Fieldlink codec send Observation values rounded to their own stated error (bounds rounded up, at most 1.2x larger, always containing the original)? | (Owner) Yes, for the shared codec research. Not yet a Protocol contract | #110 |
| D312 | 2026-12-02 | Should Core issue every Atlas ID, shorter than UUIDs (Q211)? | (Owner) Core issues short IDs for its own IDs only (Task, Asset, Object): anything that needs Core to be useful. IDs an Asset starts itself, such as Observation thread IDs, stay Asset-chosen so an Asset out of contact keeps working. Make IDs smaller. Protocol change still to be specified | #110 |
| D313 | 2026-12-02 | Should Observation thread IDs get smaller while the maker still chooses them? | (Owner) Yes. A thread ID is the maker's short Core-issued ID plus a number the maker counts up itself, so no two makers collide and an Asset out of contact can still start threads. Proposed Protocol change, still to be specified | #110 |
| D314 | 2026-12-02 | May a Fieldlink codec round Observation ellipse orientation by up to 0.125 degrees when the decoded ellipse still contains the original? | (Owner) Yes, same rule as D311 | #110 |
| D315 | 2026-12-02 | May a Fieldlink codec round Observation area corners to within 8 cm, keeping their order? | (Owner) Yes | #110 |
| D316 | 2026-12-02 | How large may the codec's built-in tables (such as a text model) be? | (Owner) No practical limit. Assets and gateways run on relatively modern hardware; size is not expected to limit the design | #110 |
| D317 | 2026-12-02 | Should Observation descriptions and failure reasons have a length cap so they fit one Fieldlink packet? | (Owner) No cap for now. Operators keep notes short; notes over about 80 characters may take 2 to 3 packets. Revisit if needed | #110 |
| D318 | 2026-12-02 | How does Core keep short IDs (D312) and thread counters (D313) from ever being reused? | (Owner) One counter per ID kind that never repeats, across runs and restarts. Core saves the counter before it issues an ID; restoring an old database moves the counter forward, never back. Assets save their thread counter across reboots. Core's API accepts short IDs. Protocol change still to be specified | #110 |
| D319 | 2026-12-02 | What does a Fieldlink codec do when rounding area corners (D315) would break the shape, such as folding a thin area flat so Core cannot compute it? | (Owner) Round, then check: the encoder runs Core's own area calculation on the rounded corners and sends exact corners only for that record if the shape broke. Areas are not kept exact by category | #110 |
| D320 | 2026-12-02 | How do both ends of a Fieldlink agree on the exact text model, tokenizer, prompt and integer math? | (Owner) One fixed codec profile. The Asset sends the profile's fingerprint once at registration and the gateway refuses a mismatch. No per-record profile byte or checksum; changing the profile is an upgrade of both ends together | #110 |
| D321 | 2026-12-03 | Who decides which Commands an Asset can run right now? | (Owner) The Asset reports current Command availability on registration and whenever availability changes (not on every heartbeat). Core forwards it and rejects unavailable Commands. Encodes as a bitmask in the binary Fieldlink codec (1 bit per Command). Protocol change still to be specified | #128 |
| D322 | 2026-12-03 | What is the wire form of a short Core-issued ID? | (Owner) Typed string on the Core API (such as `A1`, `T42`, `O7`), stripped to a plain variable-length integer in the binary Fieldlink codec so it costs zero extra radio bytes. Protocol change still to be specified | #137 |
| D323 | 2026-12-03 | What happens to existing UUIDs in stored data and in-flight messages when short IDs land? | (Owner) Clean cutover. Greenfield project with no existing deployments or stored data to migrate | #137 |
| D324 | 2026-12-03 | How does Core prevent a restored backup from rolling ID counters backward (D318)? | (Owner) Keep ID counters in a separate local counter file (not overwritten by normal restores), with an explicit floor or bump option if an Admin restores onto a new host | #137 |
| D325 | 2026-12-03 | How does an Asset learn its short Core-issued ID before starting its first Observation thread (D313)? | (Owner) Core returns the short Asset ID in the registration reply, and the gateway passes it through to the Asset so the Asset can form its own thread IDs. Refines D117 | #137, `GLOSSARY.md` |
| D326 | 2026-12-03 | Where does the Fieldlink codec live? | (Owner) As its own shared top-level package (like `protocol/`), reusable across Atlas components and other systems | #138 |
| D327 | 2026-12-03 | Is bounded rounding (D311) always on, or chosen per Asset or per record kind? | (Owner) Always on for measurements that carry an explicit error bound; exact fields (timestamps, and future high-precision RF timing fields such as TDOA) stay exact | #138 |
| D328 | 2026-12-03 | What is the real per-packet overhead on the Fieldlink? | (Owner) Not decided yet; depends on the RF Fieldlink chosen later. Keep benchmarking +0, +8 and +14 B | #138 |
| D329 | 2026-12-03 | What does an Asset do with a very long note that takes seconds to encode in the neural text profile? | (Owner) Not expected to be an issue in practice; include a local work-limit safety valve that falls back to plain text so an Asset never stalls | #139 |
| D330 | 2026-12-03 | Which Asset hardware must pass the neural text profile checks, and is SmolLM2-360M fixed? | (Owner) Single-board companion computer (Raspberry Pi class), not the flight controller. Precomputing static prompt state (KV-cache) is encouraged, and the choice is not locked to SmolLM2-360M if a smaller, domain-tuned or static approach performs better on real Pi hardware and captured traffic | #139 |

## Open questions

| # | Question | Blocks |
| --- | --- | --- |
| Q151 | Should larger CI runs use faster-than-real time (D153)? Needs a fake clock in Core and the gateway | Nothing yet |
| Q166 | (Owner, future) Tracks: a typed entity, like Assets and geo features. What is a track, and are Observations still entities? Partly settled by D195 to D197 | Nothing yet |
