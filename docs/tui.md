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

Install a Plugin by its Docker image reference and a local name. Start Core
before starting the Plugin. The image receives ATLAS_CORE_URL, ATLAS_API_KEY
and ATLAS_SETTINGS (JSON). Its trust certificate is mounted at /tls/cert.pem.
Stop and start the selected service to apply its settings.

For a throwaway run, select **Set Core mode for next start**, enter `open`,
then stop and start Core. The menu shows **OPEN** while every caller has
Admin access without credentials. Select `closed` and restart to restore
authentication. Accounts and API keys saved during either mode persist.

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

The gateway uses its authenticated Core `/events` WebSocket for state updates.
It sends an Asset ID as a text message to subscribe. For an Asset owned by that
gateway, Core replies with `{ type: "assetState", assetId, state }` and sends
the same frame after each change. Other IDs receive a single frame with
`state: null`. The state matches `GET /assets/:id/state`.
On reconnect the gateway subscribes again to receive each Asset's current state.
