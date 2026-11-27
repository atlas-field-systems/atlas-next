import asyncio
import sys

from scenario import ROOT, core, gateway


async def command(*args):
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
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
