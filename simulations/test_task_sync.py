import asyncio

import pytest

from runner import execute, load


@pytest.mark.parametrize(
    "name",
    [
        pytest.param(name, marks=pytest.mark.scenario(name))
        for name in ("movement", "reorder", "refusal", "pause_cancel")
    ],
)
def test_task_scenario(name):
    asyncio.run(execute(load(name), {}))
