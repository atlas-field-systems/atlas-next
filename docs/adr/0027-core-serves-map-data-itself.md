---
status: accepted
date: 2026-11-30
---

# Core serves map data itself

Core serves the map data every part of Atlas uses: vector tiles, terrain, "height at this point" and the geoid (D263, D271, D272). It mirrors open sources in their own standard formats (D267) and caches them, keeps a low-detail world layer at all times (D273), and holds a prepared operating area at full detail (D265, D277). Clients, fusion and Observation areas all read from Core.

We chose this over a Plugin that serves terrain, and over each client fetching public tile servers. A Plugin may or may not be connected, so nothing could rely on its data. Public servers fail when Atlas runs on one box with no internet (D264), and give each client its own idea of the ground. With Core as the one source, Atlas can build features that assume map data is always there.

## Consequences

- Core grows a cache, a world layer download and an Admin-only call to prepare the operating area (D268, D269, D275).
- Core needs storage for tiles and terrain. The world layer is downloaded, not built into the Docker image.
- The Command Interface stops fetching OpenFreeMap, Mapterhorn and cdn.proj.org directly. Custom tile URLs typed into Settings keep working.
- Map data endpoints become part of the Protocol and need the owner's approval.
