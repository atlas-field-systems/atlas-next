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


def test_bounded_expectation_reports_name_on_timeout():
    import ssl

    import pytest

    from operator_client import FailedExpectation, Operator

    async def run():
        results = []
        operator = Operator("unused", ssl.create_default_context())
        operator.on_expect = lambda name, passed: results.append((name, passed))

        async def waiting(path, body=None, method=None):
            await asyncio.Event().wait()

        operator.request = waiting
        with pytest.raises(FailedExpectation, match="flight reaches destination"):
            await operator.expect("flight reaches destination", bool, timeout=0.01)
        assert results == [("flight reaches destination", False)]

    asyncio.run(run())
