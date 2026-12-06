import os
from collections.abc import Generator, Iterator
from pathlib import Path

import pytest

from runner import discover, scenario_completions

EXPLORATORY_SCENARIOS: set[str] = set()
_completed = pytest.StashKey[set[str]]()
_verified = pytest.StashKey[set[str]]()


@pytest.fixture(autouse=True)
def isolated_simulated_asset_state(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("ATLAS_SIM_ASSET_STATE_DIR", str(tmp_path / "asset-state"))


def _record_coverage(message: str) -> None:
    artifact_dir = os.getenv("ATLAS_TEST_ARTIFACT_DIR")
    if artifact_dir:
        directory = Path(artifact_dir)
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "scenario-coverage.txt").write_text(message + "\n")


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--check-scenario-coverage",
        action="store_true",
        help="Require coverage for every discoverable Scenario.",
    )


def pytest_configure(config: pytest.Config) -> None:
    if config.getoption("--check-scenario-coverage") and not config.getoption(
        "collectonly"
    ):
        config.stash[_verified] = set()


def pytest_collection_finish(session: pytest.Session) -> None:
    if not session.config.getoption("--check-scenario-coverage"):
        return
    required = set(discover()) - EXPLORATORY_SCENARIOS
    missing = required - {name for item in session.items for name in _scenarios(item)}
    if missing:
        message = "Unclassified Scenarios: " + ", ".join(sorted(missing))
        _record_coverage(message)
        raise pytest.UsageError(message)


def _scenarios(item: pytest.Item) -> Iterator[str]:
    for marker in item.iter_markers("scenario"):
        yield from marker.args


@pytest.hookimpl(wrapper=True)
def pytest_runtest_call(item: pytest.Item):
    if _verified not in item.config.stash:
        return (yield)
    completed: set[str] = set()
    item.stash[_completed] = completed
    token = scenario_completions.set(completed)
    try:
        return (yield)
    finally:
        scenario_completions.reset(token)


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(
    item: pytest.Item,
) -> Generator[None, pytest.TestReport, pytest.TestReport]:
    report = yield
    if report.when == "call" and report.passed and _verified in item.config.stash:
        completed = item.stash.get(_completed, set())
        item.config.stash[_verified].update(completed.intersection(_scenarios(item)))
    return report


@pytest.hookimpl(optionalhook=True)
def pytest_testnodedown(node, error) -> None:
    if _verified in node.config.stash:
        node.config.stash[_verified].update(
            node.workeroutput.get("completed_scenarios", [])
        )


@pytest.hookimpl(wrapper=True)
def pytest_runtestloop(session: pytest.Session) -> Generator[None, bool, bool]:
    result = yield
    config = session.config
    if _verified not in config.stash:
        return result
    workeroutput = getattr(config, "workeroutput", None)
    if workeroutput is not None:
        workeroutput["completed_scenarios"] = sorted(config.stash[_verified])
        return result
    missing = set(discover()) - EXPLORATORY_SCENARIOS - config.stash[_verified]
    if missing:
        message = "Scenarios without a passing test: " + ", ".join(sorted(missing))
        _record_coverage(message)
        pytest.exit(message, returncode=pytest.ExitCode.TESTS_FAILED)
    _record_coverage("Every required Scenario completed in a passing test.")
    return result
