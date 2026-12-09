# Command Interface

The Command Interface for [#90](https://github.com/atlas-field-systems/atlas-next/issues/90) is a static React application for watching a Core Run, inspecting Assets and Observations, drawing Geo features, and requesting Tasks.

Use the Command Interface on a laptop. Detected mobile browsers show a laptop-required notice before connecting to Core. Firefox on Android can open the laptop layout in desktop mode with a mouse attached.

From the repository root, use Node 24 or newer with uv and OpenSSL installed, install the dependencies with `npm ci`, and run `npm run demo -w interface`. The demo prints a local map URL and starts its own Core, gateway, and simulated Assets. Stop it with Ctrl+C.

Open `/map` for the map. In a closed Run, `/map` redirects to `/login` and returns after sign-in. In an Open Run, it goes straight to the map. Select an Asset on the map, open Assets to inspect it, then close and reopen the panel. Double-click an Asset on the map to open its details directly. In the list, a single click selects and a double-click centers the map.

To use a running Open Core, set `ATLAS_CORE_URL` to its HTTPS origin and `ATLAS_CORE_CA` to the PEM certificate for a private CA or self-signed development certificate. Run `npm run dev -w interface` and open `/map`. The development server proxies the Picture stream to Core.

To run the browser suite with Chrome installed, run `npm run check:browser` from the repository root. It starts a fresh demo on port 4173, waits for the map, and runs the suite against it, as CI does. The suite creates Tasks and Geo features in that demo, so each run needs a fresh one. It also starts isolated Core instances for additional workflows. It prints the artifact directory with the demo log, the JUnit report, and rerun instructions. Set `ATLAS_TEST_ARTIFACT_DIR` to choose the directory. To rerun one spec against a demo you already started, set `ATLAS_INTERFACE_URL` to its URL and run `node --test interface/testing/<file>.spec.mjs`. CI splits the suite into three shards, each with its own fresh demo. To run one shard, set `ATLAS_BROWSER_SHARD` to `1/3`, `2/3` or `3/3`.

To read what Core serves through a running demo, send the Protocol version header, for example:

```sh
curl -H "Atlas-Protocol-Version: $(node --input-type=module -e "import { protocolVersion } from './protocol/index.ts'; console.log(protocolVersion)")" http://127.0.0.1:4173/picture
```

## Hosting

The Core container builds the interface and serves its static bundle from the same HTTPS origin as the Core API. Open `/map` or `/login` directly. Core serves those routes from the interface entry point while API paths keep their normal authentication and status responses. The container image can also be used as an API-only deployment by setting `ATLAS_INTERFACE_DIR` to a directory without `index.html`.

For a separate static host, run `npm run build -w interface` and publish `interface/dist`. Set `VITE_ATLAS_CORE_BASE_URL` at build time to the Core HTTPS origin. Set Core's `ATLAS_INTERFACE_ORIGIN` to the exact HTTPS origin of that host to opt in to CORS. Core answers preflight requests and permits the interface's API methods and headers only for that origin. The host must allow browser requests to Core and WebSocket connections to `/events`; the development server's `ATLAS_CORE_URL` and `ATLAS_CORE_CA` settings only configure its local proxy.

## Map dependency

The tarball in `vendor/` includes `ridgeline-elevation-fetch.patch` so Ridgeline's terrain sampler can use Core authentication. To rebuild it, apply the patch at the pinned release, then run `pnpm install --frozen-lockfile`, `pnpm build`, and `npm pack`. [Ridgeline v0.2.0 (d9733f6)](https://github.com/the-Drunken-coder/Ridgeline/tree/d9733f6d95bb76ee158bf49afd68cbc8deca0442). Ridgeline now publishes as `ridgeline-map`; Atlas keeps importing it as `@ridgeline/map` through the dependency name in `package.json`.

In the simulator demo, the symbol preview on `/map?symbols` renders the 20 curated entries from [SIDC Kit’s catalog at ea04c9b](https://github.com/the-Drunken-coder/sidc-kit/tree/ea04c9b96b0d5ba66e5f46bd87b6d23f86260c6c/src/data/catalog) using the installed renderer. Sample locations are for visual comparison.

Select a rover or aircraft and right-click the map for **Move To**. Each destination creates a Task in Core; Shift + right-click skips the menu. In Asset details, the Task queue shows running Tasks first and then Core’s wanted order. Use the arrows to reorder waiting Tasks. **Awaiting Asset** stays visible while the reported order differs. The numbers on the map match the panel. Right-click a waypoint or use the panel to request cancellation. Cancellation stays available when Core is reachable and the Asset is out of contact. The queue marks its last known state as stale. Core stores each Task’s submitted destination and altitude.

Use the map controls to zoom, reset the bearing, go fullscreen, read the scale, and see the map center in the selected coordinate format. Enter longitude and latitude to jump to a location. **Globe** and **3D terrain** are independent options in Settings.

Under **Geo features**, draw points, lines, areas, circles, rectangles, and arrows. Drafts have vertex and edge snapping, undo and redo, and live measurements. A feature can have a shared name. Core saves ordinary geometry, so saved circles, rectangles, and arrows reopen as editable outlines.

Enable **3D aircraft** in Settings to place aircraft at their reported height. Atlas uses the [NGA EGM2008 grid served by PROJ](https://cdn.proj.org/) to convert WGS84 ellipsoid heights for the default Copernicus-based terrain. It fetches nearby grid blocks on demand. If conversion data is unavailable, the aircraft stays on the 2D map.

An Asset that declares `camera` can report its optical bearing clockwise from true north, its elevation from horizontal (positive up), and its horizontal and vertical fields of view (`fovX` and `fovY`). The selected in-contact aircraft shows a footprint when its camera also has a configured maximum range. In Asset details, set **Camera display range (m)** to the camera’s maximum slant range for the overlay. The setting stays in this browser. The demo starts with a 500 m display range and two airborne cameras with different fields of view. Their Observations include both bearing-only and bearing-with-range detections, with recorded observer coordinates, altitude, and elevation. **Camera terrain visibility** adds an approximate terrain mask on compatible GPUs.

A selected Asset shows corner brackets and a hovered Asset a short underline, so the native symbol outline stays legible (D248).

Observation points show the reported horizontal error outline. Bearing-only Observations show open directional guides at the current map scale. Hover or select one in the feed to extend its guides across the view. Measured ranges keep their closed shapes. The map does not draw observer-position uncertainty (D257).
