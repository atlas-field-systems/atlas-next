import asyncio
import sys

from scenario import ROOT, core, gateway


async def command(*args):
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        "-O",
        ROOT / "simulations/runner.py",
        "registration",
        *args,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr = await proc.communicate()
    return proc.returncode, stderr.decode()


def test_named_failure_on_live_endpoints(tmp_path):
    async def run():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            endpoints = (
                "--core",
                url,
                "--gateway",
                link,
                "--ca",
                str(tmp_path / "cert.pem"),
            )
            code, message = await command(*endpoints, "--expected-type", "rover")
            assert code != 0
            assert "new rover registered" in message
            code, message = await command(*endpoints)
            assert code == 0, message

    asyncio.run(run())


def test_default_expectation_waits_past_a_pre_write_picture(tmp_path):
    import ssl

    from operator_client import Operator

    async def run():
        async with core(tmp_path) as url:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            async with operator.watch_picture():
                await operator.expect("initially empty", lambda p: not p["gateways"])
                # Subscribing here seeds the buffer with the empty picture before registration.
                async with operator.picture_updates() as updates:
                    created = await operator.request("/gateways/registrations", {})
                    picture = await operator.expect(
                        "registered gateway",
                        lambda p: bool(p["gateways"]),
                        updates=updates,
                    )
                    assert isinstance(created, dict)
                    assert isinstance(picture, dict)
                    assert picture["gateways"][0]["gatewayId"] == created["gatewayId"]

    asyncio.run(run())


def test_bounded_expectation_reports_name_on_timeout(tmp_path):
    import ssl

    import pytest

    from operator_client import FailedExpectation, Operator

    async def run():
        async with core(tmp_path) as url:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            results = []
            pictures = []
            operator.on_expect = lambda name, passed: results.append((name, passed))
            operator.on_picture = pictures.append
            with pytest.raises(FailedExpectation, match="asset appears"):
                await operator.expect(
                    "asset appears", lambda picture: bool(picture["assets"]), timeout=1
                )
            assert pictures and all(not picture["assets"] for picture in pictures)
            assert results == [("asset appears", False)]

    asyncio.run(run())


def test_scenario_switches_to_event_evidence_then_resumes_with_fresh_picture(tmp_path):
    from contextlib import asynccontextmanager

    from runner import execute

    async def run():
        pictures = asyncio.Queue()

        @asynccontextmanager
        async def observe(operator, gateway_url):
            operator.on_picture = pictures.put_nowait
            yield

        async def scenario(run):
            assert (await pictures.get())["gateways"] == []
            async with run.operator.events() as events:
                created = await run.operator.request("/gateways/registrations", {})
                registered = await run.operator.next_event(
                    "gateway registration logged",
                    events,
                    lambda e: e["type"] == "gatewayRegistration",
                )
                assert registered["gatewayId"] == created["gatewayId"]
                assert pictures.empty()
            fresh = await pictures.get()
            assert [g["gatewayId"] for g in fresh["gateways"]] == [created["gatewayId"]]

        async with asyncio.timeout(8), core(tmp_path) as url:
            await execute(
                scenario,
                {},
                url,
                "ws://unused",
                str(tmp_path / "cert.pem"),
                observe=observe,
            )

    asyncio.run(run())


def test_bounded_expectation_observes_endpoint_changes_outside_picture(tmp_path):
    import ssl

    from operator_client import Operator

    async def run():
        async with core(tmp_path) as url:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            observed_empty = asyncio.Event()

            def has_key(keys):
                if not keys:
                    observed_empty.set()
                return any(key["name"] == "Scenario" for key in keys)

            async with asyncio.timeout(5), asyncio.TaskGroup() as group:
                group.create_task(
                    operator.expect(
                        "key created", has_key, path="/admin/api-keys", timeout=3
                    )
                )
                await observed_empty.wait()
                await operator.request("/admin/api-keys", {"name": "Scenario"})

    asyncio.run(run())


def test_expect_propagates_permanent_read_and_predicate_errors(tmp_path):
    import ssl
    from urllib.error import HTTPError

    import pytest

    from operator_client import Operator

    async def run():
        async with core(tmp_path) as url:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            for path in (
                "/unknown",
                "/tasks/missing",
                "/assets/missing/queue",
                "/assets/missing/tasks",
            ):
                with pytest.raises(HTTPError) as error:
                    await operator.expect(
                        "missing resource", lambda _: True, path=path, timeout=2
                    )
                assert error.value.code == 404

            calls = []

            def predicate(picture):
                calls.append(picture)
                raise ConnectionResetError("predicate failed")

            with pytest.raises(ConnectionResetError, match="predicate failed"):
                await operator.expect("predicate error", predicate, timeout=2)
            assert len(calls) == 1

    asyncio.run(run())


def test_expect_reconnects_to_fresh_picture(tmp_path):
    import ssl
    from urllib.parse import urlsplit

    from operator_client import Operator
    from scenario import process

    async def run():
        snapshots = asyncio.Queue()
        async with asyncio.timeout(10), asyncio.TaskGroup() as checks:
            async with core(tmp_path) as url:
                operator = Operator(
                    url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
                )
                old = await operator.request("/gateways/registrations", {})
                assert isinstance(old, dict)
                operator.on_picture = snapshots.put_nowait
                waiting = checks.create_task(
                    operator.expect(
                        "only the new gateway appears",
                        lambda p: (
                            len(p["gateways"]) == 1
                            and p["gateways"][0]["gatewayId"] != old["gatewayId"]
                        ),
                        timeout=8,
                    )
                )
                initial = await snapshots.get()
                assert [g["gatewayId"] for g in initial["gateways"]] == [
                    old["gatewayId"]
                ]
            async with process(
                "simulations/open-core.mjs", tmp_path, str(urlsplit(url).port)
            ):
                assert (await snapshots.get())["gateways"] == []
                fresh = await operator.request("/gateways/registrations", {})
                assert isinstance(fresh, dict)
                await waiting
                updated = await snapshots.get()
                assert [g["gatewayId"] for g in updated["gateways"]] == [
                    fresh["gatewayId"]
                ]

    asyncio.run(run())


def test_nested_expectation_failure_keeps_its_name():
    import pytest

    from operator_client import FailedExpectation
    from runner import execute

    async def example(run):
        async with asyncio.TaskGroup(), asyncio.TaskGroup():
            run.operator.check("sample expectation", False)

    with pytest.raises(FailedExpectation, match="sample expectation"):
        asyncio.run(execute(example, {}, "https://localhost", "ws://localhost"))


def test_optional_setting_accepts_json_values():
    from runner import parse_value

    parse = parse_value(None)
    assert parse('"my label"') == "my label"
    assert parse("null") is None


def test_cli_keeps_scenario_settings_separate_from_connection_options(
    tmp_path, monkeypatch, capsys
):
    import runner

    catalog = tmp_path / "scenarios"
    catalog.mkdir()
    (catalog / "options.py").write_text(
        "async def options(run, name='', core='', gateway='', ca='', secret=''):\n"
        "    print(run.operator.url, run.gateway, run.secret)\n"
        "    print(name, core, gateway, ca, secret)\n"
    )
    (catalog / "unrelated.py").write_text(
        "async def unrelated(run):\n    print('unrelated ran')\n"
    )
    monkeypatch.syspath_prepend(str(tmp_path))
    monkeypatch.setattr(runner, "SCENARIOS", catalog)
    connection = [
        "--core",
        "https://localhost",
        "--gateway",
        "ws://localhost",
        "--secret",
        "link-secret",
    ]
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "runner.py",
            "options",
            *connection,
            "--name",
            "my label",
            "--setting.core",
            "a",
            "--setting.gateway",
            "b",
            "--setting.ca",
            "c",
            "--setting.secret",
            "d",
        ],
    )
    runner.main()
    assert capsys.readouterr().out.splitlines() == [
        "https://localhost ws://localhost link-secret",
        "my label a b c d",
    ]
    monkeypatch.setattr(sys, "argv", ["runner.py", "unrelated", *connection])
    runner.main()
    assert capsys.readouterr().out.strip() == "unrelated ran"


def test_cli_names_asset_identification_deadline(tmp_path):
    import json

    from websockets.asyncio.client import connect
    from websockets.asyncio.server import serve

    from scenario import handshake, hello

    async def run():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            reports = []

            async def overlap(client):
                greeting = await client.recv()
                async with connect(link) as peer, connect(link) as upstream:
                    await handshake(peer, hello(identity="other"))
                    await upstream.send(greeting)
                    await client.send(await upstream.recv())  # welcome
                    await client.send(await upstream.recv())  # full state
                    # Consume the identifying report while leaving the Picture stream open.
                    reports.append(json.loads(await client.recv()))
                    await client.wait_closed()

            async with serve(overlap, "127.0.0.1", 0) as relay:
                port = relay.sockets[0].getsockname()[1]
                code, message = await command(
                    "--core",
                    url,
                    "--gateway",
                    f"ws://127.0.0.1:{port}",
                    "--ca",
                    str(tmp_path / "cert.pem"),
                )
            assert [frame["record"]["kind"] for frame in reports] == ["battery"]
            assert code != 0
            assert "Core did not identify the newly registered Asset" in message

    asyncio.run(run())
