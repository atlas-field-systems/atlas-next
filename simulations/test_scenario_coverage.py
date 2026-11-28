import os
from pathlib import Path
from shutil import copyfile

import pytest

pytest_plugins = ["pytester"]


@pytest.mark.parametrize("skipped", [True, False], ids=["skipped", "marked-no-op"])
def test_unexecuted_scenario_is_named_alongside_an_unrelated_failure(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch, skipped: bool
):
    simulations = Path(__file__).parent
    monkeypatch.setenv("PYTHONPATH", str(simulations), prepend=os.pathsep)
    artifacts = pytester.path / "artifacts"
    monkeypatch.setenv("ATLAS_TEST_ARTIFACT_DIR", str(artifacts))
    copyfile(simulations / "pyproject.toml", pytester.path / "pyproject.toml")
    (pytester.mkdir("scenarios") / "coverage_probe.py").touch()
    skip_marker = '@pytest.mark.skip(reason="Scenario did not run")' if skipped else ""
    pytester.makepyfile(
        f"""
        from pathlib import Path

        import pytest
        import runner

        runner.SCENARIOS = Path(__file__).with_name("scenarios")

        @pytest.mark.scenario("coverage_probe")
        {skip_marker}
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
    result.assert_outcomes(failed=1, skipped=int(skipped), passed=int(not skipped))
    result.stdout.fnmatch_lines(["*Scenarios without a passing test: coverage_probe*"])
    assert (artifacts / "scenario-coverage.txt").read_text().strip() == (
        "Scenarios without a passing test: coverage_probe"
    )
