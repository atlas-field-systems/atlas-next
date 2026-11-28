import os
from pathlib import Path
from shutil import copyfile

import pytest

pytest_plugins = ["pytester"]


def test_skipped_scenario_is_named_alongside_an_unrelated_failure(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch
):
    simulations = Path(__file__).parent
    monkeypatch.setenv("PYTHONPATH", str(simulations), prepend=os.pathsep)
    copyfile(simulations / "pyproject.toml", pytester.path / "pyproject.toml")
    (pytester.mkdir("scenarios") / "coverage_probe.py").touch()
    pytester.makepyfile(
        """
        from pathlib import Path

        import pytest
        import runner

        runner.SCENARIOS = Path(__file__).with_name("scenarios")

        @pytest.mark.scenario("coverage_probe")
        @pytest.mark.skip(reason="Scenario did not run")
        def test_scenario():
            pass

        def test_unrelated():
            pytest.fail("unrelated failure")
        """
    )

    result = pytester.runpytest_subprocess(
        "-p", "conftest", "--check-scenario-coverage"
    )

    assert result.ret == pytest.ExitCode.TESTS_FAILED
    result.assert_outcomes(failed=1, skipped=1)
    result.stdout.fnmatch_lines(["*Scenarios without a passing test: coverage_probe*"])
