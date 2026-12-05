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


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        *(
            (RuntimeError(message), "RuntimeError")
            for message in ["", " \t\n ", "\ufeff \u0085 \ufeff", "page\fbreak"]
        ),
        (type("Bad\fName", (Exception,), {})(), "Command failed"),
    ],
)
def test_override_with_invalid_exception_text_reports_failure(error, reason):
    async def scenario(run):
        async def fail(asset, command, builtin):
            raise error

        async with registered_asset(run, "quadcopter", overrides={"takeoff": fail}) as (
            asset_id,
            _,
        ):
            path = await task(run.operator, asset_id, {"name": "takeoff"})
            await expect_state(run.operator, path, "failed")
            await expect_value(
                run.operator, path, lambda row: row["task"]["reason"], reason
            )

    asyncio.run(execute(scenario, {}))


@pytest.mark.parametrize(
    ("reason", "message"),
    [
        (" \t ", "must contain non-whitespace text"),
        ("page\fbreak", "follow the Protocol note rule"),
    ],
)
def test_refusal_cli_rejects_invalid_reason(reason, message):
    result = subprocess.run(
        [sys.executable, ROOT / "simulations/runner.py", "refusal", "--reason", reason],
        check=False,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert result.returncode == 1
    assert message in result.stderr
