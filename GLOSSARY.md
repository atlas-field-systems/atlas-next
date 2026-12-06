# atlas-next

Atlas is civilian field-coordination software. One person in a field watches drones, rovers and sensors in one shared picture and sends them work.

## Language

**Asset**:
A drone, sensor, or other equipment that Atlas watches and sends work to. An Asset holds its own state, such as its position.
_Avoid_: device, vehicle, node

**Camera report**:
An Asset report giving the camera’s optical bearing clockwise from true north, elevation from horizontal, and horizontal and vertical fields of view. These values can change independently of the Asset’s position and heading.

**Protocol**:
The definitions of the shared records every part of Atlas builds and checks, plus the one validator for them. It does not define how programs talk.
_Avoid_: schema, wire format

**Core**:
The server that keeps the shared picture and serves the Core API.
_Avoid_: backend, hub

**Core API**:
How other programs talk to Core. Owned by Core, not Protocol.

**Event log**:
The append-only record of every shared record Core has accepted.
_Avoid_: history, audit log

**Shared picture**:
The current state of every Asset, Task, Observation, geo feature and Object, built from the event log.
_Avoid_: state, world model

**Run**:
One session of Core, from start to stop. Each run starts with an empty picture and event log; administrative data and settings carry over.
_Avoid_: session, mission

**Open run**:
A run with the `open` Core setting on: no API keys or logins, and every caller acts as an Admin. For testing only.

**Picture stream**:
The shared picture as Core serves it live: the whole picture when a program connects, then every changed record.
_Avoid_: feed, subscription, live picture

**Picture stream replica**:
A client's copy of the shared picture. It applies snapshots and changes, retains the last readable value for an unreadable part, and reports which records and parts need attention (D368, D369, D371).

**Diagnostic log**:
A program's own log for debugging. Not a shared record and not part of the event log.
_Avoid_: debug log, trace

**Registration**:
An Asset joining a run. Core gives the Asset ID in reply, to the gateway, which keeps it and passes the short Asset ID to the Asset so it can form Observation thread IDs (D325).
_Avoid_: enrollment, pairing, provisioning

**Asset ID**:
The ID Core gives an Asset at registration. It is valid for one run only, and kept if the Asset drops out and returns within the run. A short typed ID such as `A7` that Core never issues twice (D318, D335). The gateway passes it to the Asset in its `welcome` (D337).

**Asset description**:
What an Asset says it is at registration: its Asset type, the reports it sends, and the Commands and Asset settings it supports. Fixed for the run.
_Avoid_: capabilities, manifest, profile

**Asset type**:
What kind of Asset it is, from one fixed list in Protocol: quadcopter, fixed wing, rover or sensor. Fixed for the run. Command Interfaces treat and show Assets by type. A label only: the Asset description still says what the Asset can do.
_Avoid_: class, model, platform

**Command**:
A defined kind of work that can be completed, such as move to. An Asset declares which Commands it supports. A Command is the definition of a Task.
_Avoid_: action, capability, verb

**Command availability**:
The Commands an Asset would accept right now as the next Task added to its queue (D332). Always some of the Asset description's Commands. The Asset sends it at registration, whenever it changes, and whenever it reconnects to its gateway (D321, D334). Core shows it in the shared picture and rejects a Task whose Command is not available.
_Avoid_: enabled commands, allowed actions

**Task**:
One use of a Command, sent to one Asset. Sending a Command makes a Task. The only unit of work. A Task holds its own state, such as in progress.
_Avoid_: plan, mission, job

**Task queue**:
An Asset's ordered list of Tasks. The Asset runs them one at a time, in order, and never reorders them.
_Avoid_: schedule, plan

**Wanted order**:
The order Operators want an Asset's Task queue in. Core sends it whole to the gateway each time it changes. The Task queue shows awaiting Asset while it differs from the order the Asset reports holding.
_Avoid_: desired queue, target order

**Out of contact**:
An Asset its Fieldlink reports as not heard within that link's tolerance, or any Asset whose gateway is out of contact with Core. Its Tasks show their last reported state, marked stale, as unknown.
_Avoid_: offline, disconnected, lost

**Gateway**:
The program on an edge machine that connects Core to Assets over field links, by running Fieldlinks.
_Avoid_: bridge, relay, base station

**Gateway ID**:
What Core gives a gateway at gateway registration. The gateway sends it on every call; it, not the API key, says which gateway is calling.

**Fieldlink**:
The part a gateway runs to manage one kind of link to Assets (for example a Meshtastic radio, or IP): the hardware and the communication over it. Each Fieldlink defines whether it carries Objects.
_Avoid_: driver, transport, adapter

**Fieldlink codec**:
The shared package that encodes and decodes individual records for low-bandwidth Fieldlinks.

**Note text**:
Free text a person writes in a record: a Task's reason, a Task state report's reason or an Observation's description. It must be well-formed Unicode with no control characters except tab, newline and carriage return, and nothing from the unassigned planes 4 to 11 (D353). Protocol and the Fieldlink codec reject anything else.
_Avoid_: comment, message

**Link identity**:
What a Fieldlink uses to recognize an Asset on its link, such as a Meshtastic node ID, or the name an IP Asset sends when it connects. Only the gateway maps it to an Asset ID. Core never sees link identities.
_Avoid_: radio identity, node ID, address

**Simulated Asset**:
A program that acts as an Asset with no hardware behind it. Core cannot tell it from a real Asset.
_Avoid_: mock, fake, virtual Asset

**Simulator**:
The program that runs Scenarios. Its Simulated Assets reach a gateway through a Fieldlink, as real Assets do.
_Avoid_: sim harness, emulator

**Scenario**:
A file that starts a set of Simulated Assets and scripts what happens to them over time, such as reports, Observations, Objects and lost contact.
_Avoid_: script, mission, exercise

**Command Interface**:
The operator's app for watching Assets and requesting work. It talks to Core.
_Avoid_: GCS, dashboard, frontend

**Plugin**:
A program that connects to Core like a gateway does and offers actions. It may create Tasks.
_Avoid_: extension, add-on, integration

**Plugin ID**:
The short ID Core gives a Plugin at registration, such as `P3`. It is valid for one Run, and Core never issues it twice (D318, D336).

**Operational layer**:
The whole-Atlas scale: the Command Interface, Core, gateways and Plugins, and the IP links between them. It holds the shared picture across every gateway.

**Strategic layer**:
The scale above Atlas: systems that may one day sit over one or more Atlas deployments.

**Edge layer**:
The local scale at the edge: one gateway, its Fieldlinks and the Assets they reach. Usually over non-IP field links (for example LoRa), but an IP Fieldlink is part of it too.
_Avoid_: tactical layer

**Administrative data**:
What carries over between runs: accounts, API keys and the operating area.
_Avoid_: config, settings

**Account**:
A person who can log in on a Command Interface.
_Avoid_: user, login, profile

**API key**:
What a gateway, Command Interface or Plugin presents to connect to Core. Plugins get theirs automatically. It never identifies the caller; several programs may share one (ADR-0021).
_Avoid_: token, credential

**Operator**:
An account role that watches Assets and requests work. Cannot manage administrative data, except its own password.
_Avoid_: spectator, user, pilot

**Admin**:
An Operator who can also manage administrative data: create, view and revoke API keys, and create and remove accounts and set their roles.

**Core TUI**:
The terminal app on Core's machine that installs, starts, stops and updates Core, installs and runs Plugins, sets their settings, and creates the first Admin.
_Avoid_: TUI (alone), CLI, installer, launcher

**Gateway TUI**:
The terminal app that is the gateway: it runs the gateway, shows its link to Core, its Fieldlinks and their Assets, and sets the gateway's settings. Closing it stops the gateway, unless the gateway runs headless.
_Avoid_: TUI (alone), gateway CLI

**Observation**:
Something an Asset sees, or a Plugin works out, and where. Carries the raw measurement and its error, not a worked-out shape, and when it was observed, and what was detected. Its type is one of Point, Bearing, Bearing + range, Range only or Area. Records who made it. A link to an Object is optional. Never edited or deleted. A Track may point to it; it never points to a Track (D367).
_Avoid_: detection, sighting, track

**Observation ground area**:
The GeoJSON ground Polygon or MultiPolygon Core works out once on ingest from an Observation's raw measurement, errors and terrain, and serves beside the untouched Observation in the shared picture (ADR-0026, D305).
_Avoid_: sighting area, detection footprint

**Range**:
In a Bearing + range or Range only Observation, the straight-line distance in metres from the observer to the thing detected, not the distance over the ground. From an aircraft looking down, it runs along the line of sight (D260).
_Avoid_: ground range, distance (alone)

**Observation thread**:
The Observations one Asset or Plugin labels with the same thread ID during a Run. A thread ID is the maker's short ID when the thread started, a dot, and a number the maker counts up itself, such as `A7.12` or `P3.1` (D313, D336). Each Observation records one moment.
_Avoid_: sensor track, track (alone)

**Track**:
Data fusion's best estimate of one real-world thing, built from many Observations and other data.
_Avoid_: target, contact, entity

**Data fusion module**:
The swappable part, from the separate fusion package, that Core runs in its process to take in Observations, Asset positions and terrain and put out Tracks. Exactly one per run. Not a Plugin.
_Avoid_: tracker, fusion plugin, fusion engine

**Data feed**:
An outside data source Core serves to the rest of Atlas: either an API Core mirrors, or a dataset an Admin downloads by hand, such as state terrain. Core holds any credentials and caches the data. Not an Object.
_Avoid_: stream, API object, live Object

**Operating area**:
The one area an Admin tells Core to prepare map data for before going into the field. Core keeps that area's data at full detail.
_Avoid_: AO, region, zone

**World layer**:
The whole-world tile set Core always keeps at regional detail, about zoom 6 (D273, D276). Core downloads it on its first online start, or an **Admin** copies it to an offline Core (D275).
_Avoid_: basemap, tile cache

**Geo feature**:
A point, line or area on the map. Its optional name is shared across the Run.
_Avoid_: place, location, shape, zone

**Object**:
A file Core stores, such as a photo or imagery. Never edited, only added or deleted.
_Avoid_: file, attachment, blob

**Asset setting**:
A value on an Asset that an operator can change, defined in Protocol, such as pause. A requested change shows as awaiting Asset until the Asset reports it.
_Avoid_: config, parameter, option

**Pause**:
An Asset setting the operator turns on and off. While paused, the Asset holds where it is and starts or continues no Task.
_Avoid_: hold, stop, freeze

**Event ticket**:
A single-use credential that lets a browser open Core's event stream. Core issues it for an authenticated API key and account session. It expires after 30 seconds.
