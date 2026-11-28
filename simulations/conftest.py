from collections.abc import Generator, Iterator

import pytest

from runner import discover

EXPLORATORY_SCENARIOS: set[str] = set()
_unverified = pytest.StashKey[set[str]]()


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--check-scenario-coverage",
        action="store_true",
        help="Require coverage for every discoverable Scenario.",
    )


def pytest_collection_finish(session: pytest.Session) -> None:
    if not session.config.getoption("--check-scenario-coverage"):
        return
    required = set(discover()) - EXPLORATORY_SCENARIOS
    missing = required - {name for item in session.items for name in _scenarios(item)}
    if missing:
        raise pytest.UsageError("Unclassified Scenarios: " + ", ".join(sorted(missing)))
    if not session.config.getoption("collectonly"):
        session.config.stash[_unverified] = required


def _scenarios(item: pytest.Item) -> Iterator[str]:
    for marker in item.iter_markers("scenario"):
        yield from marker.args


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(
    item: pytest.Item,
) -> Generator[None, pytest.TestReport, pytest.TestReport]:
    report = yield
    if report.when == "call" and report.passed and _unverified in item.config.stash:
        item.config.stash[_unverified].difference_update(_scenarios(item))
    return report


@pytest.hookimpl(wrapper=True)
def pytest_runtestloop(session: pytest.Session) -> Generator[None, bool, bool]:
    result = yield
    missing = session.config.stash.get(_unverified, set())
    if missing and not session.testsfailed:
        pytest.exit(
            "Scenarios without a passing test: " + ", ".join(sorted(missing)),
            returncode=pytest.ExitCode.TESTS_FAILED,
        )
    return result
