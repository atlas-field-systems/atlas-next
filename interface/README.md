# Command Interface

The Command Interface for [#90](https://github.com/atlas-field-systems/atlas-next/issues/90) is a static React application for watching a Core Run, inspecting Assets and Observations, drawing Geo features, and requesting Tasks.

From the repository root, use Node 24 or newer with uv and OpenSSL installed, install the dependencies with `npm ci`, and run `npm run demo -w interface`. The demo prints a local map URL and starts its own Core, gateway, and simulated Assets. Stop it with Ctrl+C.

Open `/map` for the map. In a closed Run, `/map` redirects to `/login` and returns after sign-in. In an Open Run, it goes straight to the map. Select an Asset on the map, open Assets to inspect it, then close and reopen the panel. Double-click an Asset on the map to open its details directly. In the list, a single click selects and a double-click centers the map.

To use a running Open Core, set `ATLAS_CORE_URL` to its HTTPS origin and `ATLAS_CORE_CA` to the PEM certificate for a private CA or self-signed development certificate. Run `npm run dev -w interface` and open `/map`. The development server proxies the Picture stream to Core.

To run the browser suite with Chrome installed, start a fresh demo and set `ATLAS_INTERFACE_URL` to its URL. Run `npm run test:browser -w interface`. The suite creates Tasks and Geo features in that demo and starts isolated Core instances for additional workflows. It prints the artifact directory with the JUnit report and rerun instructions. Set `ATLAS_TEST_ARTIFACT_DIR` to choose the directory.

## Hosting

The Core container builds the interface and serves its static bundle from the same HTTPS origin as the Core API. Open `/map` or `/login` directly. Core serves those routes from the interface entry point while API paths keep their normal authentication and status responses. The container image can also be used as an API-only deployment by setting `ATLAS_INTERFACE_DIR` to a directory without `index.html`.

For a separate static host, run `npm run build -w interface` and publish `interface/dist`. Set `VITE_ATLAS_CORE_BASE_URL` at build time to the Core HTTPS origin. Set Core's `ATLAS_INTERFACE_ORIGIN` to the exact HTTPS origin of that host to opt in to CORS. Core answers preflight requests and permits the interface's API methods and headers only for that origin. The host must allow browser requests to Core and WebSocket connections to `/events`; the development server's `ATLAS_CORE_URL` and `ATLAS_CORE_CA` settings only configure its local proxy.

## Map dependency

Ridgeline currently distributes its library as a locally built package. The tarball in `vendor/` was built from [upstream commit d723811](https://github.com/the-Drunken-coder/Ridgeline/tree/d7238111667fdd2bdc0c789996765c668a3ade13) with the upstream locked dependencies, the included `label-offset.patch` and `anchored-context-menu.patch` applied via `git apply`, `pnpm build`, and `npm pack`. Keeping that package here lets a clean checkout install the same map without a sibling repository.

In the simulator demo, the symbol preview on `/map?symbols` renders the 20 curated entries from [SIDC Kit’s catalog at ea04c9b](https://github.com/the-Drunken-coder/sidc-kit/tree/ea04c9b96b0d5ba66e5f46bd87b6d23f86260c6c/src/data/catalog) using the installed renderer. Sample locations are for visual comparison.

Select a rover or aircraft and right-click the map for **Move To**. Each destination creates a Task in Core; Shift + right-click skips the menu. In Asset details, the Task queue shows running Tasks first and then Core’s wanted order. Use the arrows to reorder waiting Tasks. **Awaiting Asset** stays visible while the reported order differs. The numbers on the map match the panel. Right-click a waypoint or use the panel to request cancellation. Cancellation stays available when Core is reachable and the Asset is out of contact. The queue marks its last known state as stale. Core stores each Task’s submitted destination and altitude.

Under **Geo features**, choose **Point**, **Line**, or **Area** to draw on the map. A feature can have a shared name. Select a saved feature to edit its vertices or delete it.

Under **Settings**, choose **Corner marks** or **Silhouette outline** to change selection and hover feedback. The choice is saved in the browser.

Observation points show the reported horizontal error outline. Bearing and range shapes show measurement uncertainty, with a separate outline around the observer’s reported position.
