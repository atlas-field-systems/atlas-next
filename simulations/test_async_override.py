import asyncio
import subprocess
import sys

import pytest

from runner import execute
from scenario import ROOT
from scenarios._tasks import expect_state, expect_value, registered_asset, task


def test_pending_override_allows_pause_and_cancellation_after_stale_report():
    async def scenario(run):
        entered = asyncio.Event()
        stopped = asyncio.Event()

        async def hold(asset, command, builtin):
            entered.set()
            try:
                await asyncio.Future()
            finally:
                stopped.set()

        async with registered_asset(run, "quadcopter", overrides={"takeoff": hold}) as (
            asset_id,
            asset,
        ):
            await asset.send("taskState", {"taskId": "T999", "state": "done"})
            path = await task(run.operator, asset_id, {"name": "takeoff"})
            await expect_state(run.operator, path, "running")
            await asyncio.wait_for(entered.wait(), 2)
            await run.operator.request(
                f"/assets/{asset_id}/settings", {"name": "pause", "value": True}
            )
            await expect_value(
                run.operator,
                "/picture",
                lambda picture: next(
                    row["reports"].get("settings", {}).get("pause")
                    for row in picture["assets"]
                    if row["assetId"] == asset_id
                ),
                True,
            )
            await run.operator.request(path + "/cancel", {})
            await expect_state(run.operator, path, "cancelled")
            assert stopped.is_set()

    asyncio.run(execute(scenario, {}))


@pytest.mark.parametrize("message", ["", " \t\n ", "\ufeff \u0085 \ufeff"])
def test_override_with_blank_exception_reports_failure(message):
    async def scenario(run):
        async def fail(asset, command, builtin):
            raise RuntimeError(message)

        async with registered_asset(run, "quadcopter", overrides={"takeoff": fail}) as (
            asset_id,
            _,
        ):
            path = await task(run.operator, asset_id, {"name": "takeoff"})
            await expect_state(run.operator, path, "failed")
            await expect_value(
                run.operator, path, lambda row: row["task"]["reason"], "RuntimeError"
            )

    asyncio.run(execute(scenario, {}))


def test_refusal_cli_rejects_blank_reason():
    result = subprocess.run(
        [
            sys.executable,
            ROOT / "simulations/runner.py",
            "refusal",
            "--reason",
            " \t ",
        ],
        check=False,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert result.returncode == 1
    assert "refusal: Refusal reason for 'land' must contain non-whitespace text" in (
        result.stderr
    )


def test_refusal_cli_rejects_reason_outside_note_rule():
    result = subprocess.run(
        [
            sys.executable,
            ROOT / "simulations/runner.py",
            "refusal",
            "--reason",
            "page\fbreak",
        ],
        check=False,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert result.returncode == 1
    assert "follow the Protocol note rule" in result.stderr
