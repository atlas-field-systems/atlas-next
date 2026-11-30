---
status: accepted
date: 2026-11-30
---

# Core works out where an Observation could be

An Observation carries only its raw measurement and errors, never a worked-out shape. Core works out the ground area where the detected thing could be, once, from the measurement, its horizontal, vertical, range and angle errors, and terrain (D262). It serves that area beside the untouched Observation. Every client draws the same area. The data fusion module can use the same geometry later (ADR-0025).

We chose this over each client working the area out itself. The Command Interface could only use the terrain tiles its browser had loaded, so the same Observation could get a different area depending on zoom and what was on screen, and every Plugin would repeat the work. Core already plans its own terrain (D216) and will serve the shared map data every client uses (D263), so one answer comes from one place.

## Consequences

- The Protocol gains a Core-made area beside each Observation. Its shape needs the owner's approval before it lands.
- Core needs terrain and a geoid model to turn the WGS84 ellipsoid altitudes in Observations (D199) into heights above the ground.
- The Observation record itself stays raw and is never rewritten (D51).
- The Command Interface keeps only drawing and screen-scale artwork, such as how far an open-ended Bearing guide reaches (D258). Its own ground-range calculation is a stopgap until Core serves the area.
- Part of the deferred fusion work (D212) moves earlier: the terrain lookup and the area geometry.
