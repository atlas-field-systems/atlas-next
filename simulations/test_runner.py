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
            with pytest.raises(HTTPError) as error:
                await operator.expect(
                    "missing resource", bool, path="/unknown", timeout=2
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


def test_expect_retries_truncated_picture():
    import ssl

    from operator_client import Operator

    async def run():
        bodies = iter([b"{", b"{}"])

        async def reply(reader, writer):
            await reader.readuntil(b"\r\n\r\n")
            writer.write(b"HTTP/1.0 200 OK\r\nContent-Length: 2\r\n\r\n" + next(bodies))
            await writer.drain()
            writer.close()
            await writer.wait_closed()

        async with await asyncio.start_server(reply, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            operator = Operator(
                f"http://127.0.0.1:{port}", ssl.create_default_context()
            )
            await operator.expect("complete picture", lambda p: p == {}, timeout=2)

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
