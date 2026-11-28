Run these commands from `simulations/` with Node dependencies installed at the repository root.

```sh
uv run python tui.py
uv run python runner.py --help
uv run python runner.py registration
uv run python runner.py registration --core https://localhost:8443 --gateway ws://127.0.0.1:8765 --ca "$HOME/.atlas/cert.pem"
```

Omitting both endpoints starts a temporary open Core and gateway. For a protected live run, supply the Operator's program key and session through `ATLAS_API_KEY` and `ATLAS_SESSION`. Set the IP Fieldlink secret through `ATLAS_GATEWAY_SECRET`.

Put each Scenario in `scenarios/<name>.py` as an async function of the same name. Set a module-level string such as `ASSETS = "rover"` to describe the Assets in the TUI catalog. Without it the catalog displays “Unspecified”. The first parameter receives the run. Give remaining parameters defaults to expose them as command options. For example, `expected_type="quadcopter"` becomes `--expected-type quadcopter`. Settings named `core`, `gateway`, `ca`, `secret`, or `help` use a prefix, for example `--setting.core`, to leave the runner options available. Strings use plain text and other settings use JSON. A default of `None` accepts any JSON value, including a quoted string. Use `run.operator.expect(name, predicate)` to check the current Core picture. Pass `timeout=8` to wait up to eight seconds for a matching Picture stream update. After a Core restart, the Operator reconnects and checks the fresh picture. The TUI Asset table follows the same connection. For event-log evidence, use `async with run.operator.events() as events`. Picture updates resume with a fresh snapshot when that block ends. Keep predicates free of side effects. Use `path=...` to check another Core endpoint. Timed checks for values outside the picture retry that endpoint until they match or time out. Use `run.operator.check(name, passed)` for values already observed through the Core API, including events. The first failed expectation ends the run and reports its name. Check gateway frames separately as protocol errors.

Select CI Scenarios by adding their runner commands to `scripts/check-python.sh`.
