import asyncio
import json
import subprocess
from contextlib import contextmanager
from functools import cache
from pathlib import Path
from tempfile import mkdtemp

from scenario import ROOT, copy_core_logs

REDACTED = "[redacted]"


def redact(text: str, secrets: tuple[str, ...]) -> str:
    for secret in secrets:
        text = text.replace(secret, REDACTED)
    return text


def safe_settings(
    settings: dict[str, object], secrets: tuple[str, ...]
) -> dict[str, object]:
    return {
        key: REDACTED
        if key.lower().replace("-", "_")
        in {"api_key", "session", "secret", "token", "password"}
        else safe_value(value, secrets)
        for key, value in settings.items()
    }


def safe_value(value: object, secrets: tuple[str, ...]) -> object:
    if isinstance(value, str):
        return redact(value, secrets)
    if isinstance(value, list):
        return [safe_value(item, secrets) for item in value]
    if isinstance(value, dict):
        return safe_settings(value, secrets)
    return value


@cache
def source_commit() -> str | None:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "HEAD"],
            cwd=ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=5,
        ).strip()
    except subprocess.SubprocessError, OSError:
        return None


@contextmanager
def scenario_artifact(
    destination: Path,
    name: str,
    settings: dict[str, object],
    rerun: str,
    *,
    directory: Path | None,
    gateway_tolerance_ms: int | None,
    secrets: tuple[str, ...],
):
    destination.mkdir(parents=True, exist_ok=True)
    artifact = Path(mkdtemp(prefix=f"scenario-{name}-", dir=destination))
    expectations: list[dict[str, str]] = []

    def record(expectation: str, passed: bool) -> None:
        expectations.append(
            {
                "name": redact(expectation, secrets),
                "status": "passed" if passed else "failed",
            }
        )

    def save(error: BaseException | None) -> None:
        status = "passed"
        if error is not None:
            status = (
                "cancelled" if isinstance(error, asyncio.CancelledError) else "failed"
            )
        manifest = {
            "scenario": name,
            "settings": settings,
            "commit": source_commit(),
            "mode": "temporary" if directory is not None else "live",
            "expectations": expectations,
            "status": status,
            "cwd": "simulations",
            "rerun": rerun,
        }
        if gateway_tolerance_ms is not None:
            manifest["gateway_tolerance_ms"] = gateway_tolerance_ms
        if error is not None:
            manifest["error_type"] = type(error).__name__
        (artifact / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        if directory is not None:
            copy_core_logs((directory / "runs").glob("*"), artifact)

    try:
        yield record
    except BaseException as error:
        try:
            save(error)
        except OSError as artifact_error:
            error.add_note(f"Could not save Scenario artifact: {artifact_error}")
        raise
    else:
        save(None)
