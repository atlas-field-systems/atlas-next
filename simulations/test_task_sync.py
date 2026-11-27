import asyncio

import pytest

from runner import execute, load


@pytest.mark.parametrize("name", ["movement", "reorder", "refusal", "pause_cancel"])
def test_task_scenario(name):
    asyncio.run(execute(load(name), {}))
