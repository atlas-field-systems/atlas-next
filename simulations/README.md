Run these commands from `simulations/` with Node dependencies installed at the repository root.

```sh
uv run python tui.py
uv run python runner.py --help
uv run python runner.py registration
uv run python runner.py registration --core https://localhost:8443 --gateway ws://127.0.0.1:8765 --ca "$HOME/.atlas/cert.pem"
```

Omitting both endpoints starts a temporary open Core and gateway. For a protected live run, supply the Operator's program key and session through `ATLAS_API_KEY` and `ATLAS_SESSION`. Set the IP Fieldlink secret through `ATLAS_GATEWAY_SECRET`.

Simulated Assets store their Observation thread counters by link identity in
`~/.local/state/atlas/simulated-assets/threads.sqlite`. `XDG_STATE_HOME` replaces
`~/.local/state`. Set `ATLAS_SIM_ASSET_STATE_DIR` to choose the directory
directly. Keep the link identity and state directory when rebooting an Asset.

Put each Scenario in `scenarios/<name>.py` as an async function of the same name. Set a module-level string such as `ASSETS = "rover"` to describe the Assets in the TUI catalog. Without it the catalog displays “Unspecified”. The first parameter receives the run. Give remaining parameters defaults to expose them as command options. For example, `expected_type="quadcopter"` becomes `--expected-type quadcopter`. Settings named `core`, `gateway`, `ca`, `secret`, or `help` use a prefix, for example `--setting.core`, to leave the runner options available. Strings use plain text and other settings use JSON. A default of `None` accepts any JSON value, including a quoted string. Use `run.operator.expect(name, predicate)` to wait up to five seconds for a matching Core picture. Pass `timeout=8` to wait up to eight seconds. After a Core restart, the Operator reconnects and checks the fresh picture. The TUI Asset table follows the same connection. For event-log evidence, use `async with run.operator.events() as events`. Picture updates resume with a fresh snapshot when that block ends. Keep predicates free of side effects. Use `path=...` to check another Core endpoint. Timed checks for values outside the picture retry that endpoint until they match or time out. Use `run.operator.check(name, passed)` for values already observed through the Core API, including events. The first failed expectation ends the run and reports its name. Check gateway frames separately as protocol errors.

For each new Scenario, add a pytest test that runs it and checks the result. Mark
that test with `@pytest.mark.scenario("name")`, using the Scenario's name. Run
it through `runner.execute` or the Simulator TUI inside that test so the gate
can observe completion. Use short settings where they still prove the behavior.
For a Scenario intended only for manual runs, add its name to
`EXPLORATORY_SCENARIOS` in `conftest.py` and put the reason in a comment beside
the name.

`npm run check:python` verifies that every discoverable Scenario has a marked
test that completes it successfully through the runner, or an exploratory
designation. It also checks registration through the CLI.

Set `ATLAS_TEST_ARTIFACT_DIR` to retain a manifest for each named Scenario run.
The manifest records the commit, effective Scenario settings, named expectations,
status, and a rerun command relative to `simulations/`. Runs started by pytest
record the test command so it recreates any fixture settings. Temporary Runs also
retain Core's event and diagnostic logs when available. Runs against supplied
endpoints use local endpoint variables in the command and record only Scenario
metadata. Set those variables and supply connection credentials locally. Keep
Scenario settings and expectation names free of secrets.

With that variable set, the Python check also saves the pytest results and
the Scenario coverage verdict. Tests that start Core directly save the test
name, rerun command, and the temporary Core logs.
