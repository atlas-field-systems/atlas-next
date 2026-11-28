import asyncio
import json
import shlex
import sys

import pytest

import runner
from scenario import ROOT, core, gateway


async def registration_cli(*arguments: str):
    child = await asyncio.create_subprocess_exec(
        sys.executable,
        ROOT / "simulations/runner.py",
        "registration",
        *arguments,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await asyncio.wait_for(child.communicate(), 20)
    return child.returncode, (stdout + stderr).decode()


@pytest.mark.parametrize(
    "expected_type,code,status", [("quadcopter", 0, "passed"), ("rover", 1, "failed")]
)
def test_temporary_scenario_artifact(
    tmp_path, monkeypatch, expected_type, code, status
):
    monkeypatch.setenv("ATLAS_TEST_ARTIFACT_DIR", str(tmp_path))
    monkeypatch.delenv("PYTEST_CURRENT_TEST")

    actual_code, output = asyncio.run(
        registration_cli("--expected-type", expected_type)
    )

    assert actual_code == code, output
    (manifest_path,) = tmp_path.glob("scenario-registration-*/manifest.json")
    manifest = json.loads(manifest_path.read_text())
    assert manifest["scenario"] == "registration"
    assert manifest["settings"] == {"expected_type": expected_type}
    assert manifest["status"] == status
    assert manifest["expectations"] == [
        {"name": f"new {expected_type} registered", "status": status}
    ]
    assert shlex.split(manifest["rerun"]) == [
        "uv",
        "run",
        "--no-sync",
        "python",
        "runner.py",
        "registration",
        f"--expected-type={expected_type}",
    ]
    (events,) = manifest_path.parent.glob("runs/*/events.jsonl")
    assert any(
        json.loads(line).get("type") == "registration"
        for line in events.read_text().splitlines()
    )
    assert not list(manifest_path.parent.rglob("*.pem"))


def test_live_scenario_artifact_omits_connection_credentials_and_logs(
    tmp_path, monkeypatch
):
    artifacts = tmp_path / "artifacts"
    monkeypatch.setenv("ATLAS_TEST_ARTIFACT_DIR", str(artifacts))
    monkeypatch.delenv("PYTEST_CURRENT_TEST")
    secret = "fixture-gateway-secret"
    key = "fixture-api-key"
    session = "fixture-session"
    monkeypatch.setenv("ATLAS_GATEWAY_SECRET", secret)
    monkeypatch.setenv("ATLAS_API_KEY", key)
    monkeypatch.setenv("ATLAS_SESSION", session)

    async def exercise():
        ca = str(tmp_path / "cert.pem")
        async with core(tmp_path) as url, gateway(tmp_path, url, secret) as link:
            code, output = await registration_cli(
                "--core",
                url,
                "--gateway",
                link,
                "--ca",
                ca,
                "--expected-type",
                secret,
            )
            assert code == 1 and "registered" in output
            return url, link, ca

    url, link, ca = asyncio.run(exercise())
    (manifest_path,) = artifacts.glob("scenario-registration-*/manifest.json")
    raw = manifest_path.read_text()
    for value in (url, link, ca, secret, key, session):
        assert value not in raw
    manifest = json.loads(raw)
    assert manifest["status"] == "failed"
    assert manifest["expectations"] == [
        {"name": "new [redacted] registered", "status": "failed"}
    ]
    assert "${ATLAS_CORE_URL:?}" in manifest["rerun"]
    assert [path.name for path in manifest_path.parent.iterdir()] == ["manifest.json"]


def test_scenario_rerun_round_trips_an_optional_string(tmp_path, monkeypatch):
    catalog = tmp_path / "scenarios"
    catalog.mkdir()
    (catalog / "label_fixture.py").write_text(
        "async def label_fixture(run, label=None):\n"
        "    run.operator.check('label parsed', label == 'example text')\n"
    )
    monkeypatch.syspath_prepend(str(tmp_path))
    monkeypatch.setattr(runner, "SCENARIOS", catalog)
    monkeypatch.setenv("ATLAS_TEST_ARTIFACT_DIR", str(tmp_path / "artifacts"))
    monkeypatch.delenv("PYTEST_CURRENT_TEST")
    monkeypatch.setattr(
        sys, "argv", ["runner.py", "label_fixture", '--label="example text"']
    )
    runner.main()

    (manifest_path,) = (tmp_path / "artifacts").glob("scenario-*/manifest.json")
    command = shlex.split(json.loads(manifest_path.read_text())["rerun"])
    monkeypatch.setattr(sys, "argv", command[4:])
    runner.main()


def test_unmarked_fixture_retains_core_logs(tmp_path, monkeypatch):
    artifacts = tmp_path / "artifacts"
    monkeypatch.setenv("ATLAS_TEST_ARTIFACT_DIR", str(artifacts))

    async def exercise():
        async with core(tmp_path):
            pass

    asyncio.run(exercise())

    (manifest_path,) = artifacts.glob("core-test-*/manifest.json")
    manifest = json.loads(manifest_path.read_text())
    assert manifest["test"].endswith("::test_unmarked_fixture_retains_core_logs")
    (events,) = manifest_path.parent.glob("runs/*/events.jsonl")
    assert json.loads(events.read_text().splitlines()[0]) == {"type": "openRun"}
