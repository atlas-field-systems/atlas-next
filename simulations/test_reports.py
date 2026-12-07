import asyncio

import pytest

from runner import execute
from scenarios.flight import flight
from scenarios.report_refusal import report_refusal


@pytest.mark.scenario(report_refusal.__name__)
def test_report_refusal_keeps_the_asset_connected():
    asyncio.run(execute(report_refusal, {}))


@pytest.mark.scenario(flight.__name__)
def test_flight_changes_core_picture():
    asyncio.run(execute(flight, {}))
