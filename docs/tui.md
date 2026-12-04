From the checkout, run `npm ci` to install the terminal app, then
`npx --no-install atlas` to open it. Use Node 24, OpenSSL and Docker with
Compose v2 and access to the local daemon.

Install Core, start it, then select **Create first Admin**. State lives in
`~/.atlas` (override with `ATLAS_HOME`). Core listens on port 8443.
The generated certificate covers localhost, 127.0.0.1 and the Compose service
name core. For external gateways, provision a certificate and key for the
machine's reachable hostname and the service name core at cert.pem and key.pem before installation.
The bootstrap program credential is in bootstrap.key. Core updates rebuild
the checked-out source and start a fresh Run. Accounts and logs persist.

Keep `data/id-counters.sqlite` in place when restoring Core databases. For a
restore onto a new host, copy the latest counter file with Core stopped. If the
latest file is unavailable, set `idCounterFloors` in `data/settings.json`
before starting Core. Set each affected counter to at least its highest ever
issued number. For example, `"idCounterFloors": { "A": 120, "T": 630, "O": 45, "P": 7 }`
starts a fresh installation at `A121`, `T631`, `O46`, and `P8`. Core keeps
any higher counters already saved on that host.

Use Core's Admin API to manage accounts after setup. Send `POST` requests to
`/admin/accounts/create`, `/admin/accounts/remove`, or `/admin/accounts/role`.
Send `GET /admin/api-keys` to list keys, `POST /admin/api-keys` to create
one, or `DELETE /admin/api-keys/{id}` to revoke one.

Install a Plugin by its Docker image reference and a local name. Start Core
before starting the Plugin. The image receives ATLAS_CORE_URL, ATLAS_API_KEY
and ATLAS_SETTINGS (JSON). Its trust certificate is mounted at /tls/cert.pem.
Stop and start the selected service to apply its settings.

Plugins register with `POST /plugins/registrations` and receive a short
`pluginId` such as `P3`.
Send it as `Atlas-Plugin-Id` on Observation requests and on Object uploads
to record the Plugin as the maker. Keep the API key for authorization. To
keep the same ID when updating the registration within a Run, send the ID
with the registration request. Register again without the old ID in a new Run.
To start an Observation thread, append a dot and a locally saved counter to
the current Plugin ID, such as `P3.1`. Save the increment before using the ID
and reuse the full thread ID for later samples in that thread.

For a throwaway run, select **Set Core mode for next start**, enter `open`,
then stop and start Core. The menu shows **OPEN** while every caller has
Admin access without credentials. Select `closed` and restart to restore
authentication. Accounts and API keys saved during either mode persist.

## Prepare the world layer for offline use

Core downloads the world layer on its first start with internet access.
The download has vector tiles and terrain for zoom levels 0 through 6,
plus the map style, fonts, sprites, and EGM2008 geoid grid.
If the download fails, check the Run's `diagnostic.log` and restart Core to retry.

Core also caches tiles requested by viewers across Runs. Set `mapCacheBytes`
in `data/settings.json` and restart Core to change the tile cache budget.
The default is 20 GB. The world layer is stored separately.

To provision a Core that cannot reach the internet:

1. Start Core on a machine with internet access. Wait for `data/map/world` to appear in its Core installation directory.
2. Stop Core on the offline machine.
3. Copy the whole `world` directory into `data/map/` in the offline machine's Core installation directory. The default path is `~/.atlas/data/map/world`, mounted as `/data/map/world` in the container. Give the account that runs Core read access.
4. Start the offline Core. Open the Command Interface and check that the map loads.

## Add downloaded terrain

Install the world layer first. Core uses its geoid grid for height lookups.

Mapterhorn terrain mixes national height references and does not convert them
to one. Core treats it as EGM2008, as its global Copernicus base is, so heights
from Mapterhorn can be off by up to about a metre in some regions (D302). Add
downloaded terrain converted as below where exact heights matter.

Use a single-band Cloud Optimized GeoTIFF (`.tif` or `.tiff`) in
Web Mercator (EPSG:3857). Use north-up area pixels, tiles up to 512 pixels
square, and internal overviews down to 512 pixels or less on each side.
Elevation values must be in EGM2008 orthometric metres. Convert other vertical
datums before importing. Use a nodata value for gaps in coverage.

With GDAL, reproject a DEM already in EGM2008 metres, then package it with
its dataset credit. Use the dataset's own attribution text.

```sh
gdalwarp -t_srs EPSG:3857 -r near -ot Float32 -dstnodata -9999 input.tif projected.tif
gdal_translate -of COG -co COMPRESS=DEFLATE -co RESAMPLING=NEAREST \
  -mo 'TIFFTAG_COPYRIGHT=State Survey' projected.tif state-terrain.tif
```

For a USGS 3DEP 1 m DEM in NAD83(2011) UTM zone 13N with NAVD88 heights in metres,
use GDAL 3.8 and PROJ 9.4 or later on the machine that prepares the file. Check the
download metadata for the horizontal CRS and vertical datum. Substitute the
matching horizontal EPSG code for `6342` if the DEM is in a different UTM zone
or NAD83 realization. [USGS 1 m DEM collection](https://data.usgs.gov/datacatalog/data/USGS%3A77ae0551-c61e-4979-aedd-d797abdcde0e)

Run the conversion with internet access so PROJ can fetch the datum grids.
`5703` is NAVD88 height. `3857+3855` combines Web Mercator with EGM2008 height.
[GDAL vertical transformations](https://gdal.org/en/stable/programs/gdalwarp.html#vertical-transformation)

```sh
PROJ_NETWORK=ON PROJ_ONLY_BEST_DEFAULT=YES gdalwarp \
  -s_srs EPSG:6342+5703 -t_srs EPSG:3857+3855 -vshift \
  -r near -ot Float32 -dstnodata -9999 usgs-1m.tif projected.tif
gdal_translate -of COG -co BLOCKSIZE=512 -co COMPRESS=DEFLATE \
  -co RESAMPLING=NEAREST -mo 'TIFFTAG_COPYRIGHT=Source: USGS 3DEP' \
  projected.tif usgs-3dep-egm2008.tif
gdalinfo usgs-3dep-egm2008.tif
```

Check for Web Mercator and EGM2008 in the reported CRS, `LAYOUT=COG`, and
`NoData Value=-9999`. If the raster is larger than 512 pixels on either side,
check that its smallest overview fits within 512 by 512 pixels.

Copy the GeoTIFF to `data/map/terrain/` in the Core installation directory.
The default path is `~/.atlas/data/map/terrain/`, mounted as `/data/map/terrain/`
in the container. Give Core read access. For a large copy, use a temporary
suffix such as `.part`, then rename the completed file to `.tif` in that folder.

Core detects the file during the Run. The finest available terrain covers
each location, with coarser terrain filling nodata gaps. Remove a file to fall
back to the next available source. Core reports the filename stem in height
responses and includes each dataset's TIFF copyright in the map style.
Check the Run's `diagnostic.log` if Core cannot read the file.

## Gateway TUI

From a checkout, run `npm start --workspace @atlas/gateway -- /absolute/path/to/settings.json`.
To install on a separate machine with Node.js 24 or later, run
`npm pack --workspace @atlas/gateway` in the checkout, copy the resulting
tarball, and run `npm install --global ./atlas-gateway-0.0.1.tgz` on that
machine.

For a local open run, save this as `gateway.json` on the gateway machine:

```json
{
  "coreUrl": "https://localhost:8443",
  "apiKey": "",
  "ip": { "host": "127.0.0.1", "port": 8765, "secret": "" }
}
```

Start the installed gateway with Core's generated certificate:

```sh
NODE_EXTRA_CA_CERTS="$HOME/.atlas/cert.pem" atlas-gateway ./gateway.json
```

For a remote Core, use its reachable certificate hostname in `coreUrl` and
point `NODE_EXTRA_CA_CERTS` to the trusted certificate on the gateway machine.
For a closed run, set `apiKey` to a Core-issued gateway key. To accept remote
Assets, bind `ip.host` to the gateway's field-facing address and configure the
same shared secret on the gateway and Assets.

Enter a tab number to open Overview, Assets, Settings or Log. Enter `q` to stop
the gateway. In Settings, enter `e` to edit a copy of the settings file in
`$VISUAL`, `$EDITOR` or `vi`. Valid changes take effect the next time the
gateway starts. Add `--headless` after the settings path for unattended runs.

The gateway opens the Picture stream at `/events?stream=picture`. Core sends
the gateway its Assets, their Tasks, and their Task queues. On each connection,
a frame with `type: "picture"` contains the whole filtered picture, including
requested Asset settings. Later frames have `type: "pictureChange"` and carry
changed and removed records.

On the IP Fieldlink, the gateway sends `{"kind":"welcome","record":{"assetId":"A7"}}`
at registration. A connected Asset gets another `welcome` with its new Asset ID
when Core starts a new Run. Use the current ID when starting Observation threads.
Keep the original thread ID when continuing an existing thread.
