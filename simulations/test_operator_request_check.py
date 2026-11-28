import subprocess
import sys
from pathlib import Path


def check(tmp_path, fixture):
    case = tmp_path / "test_case.py"
    case.write_text(fixture)
    script = Path(__file__).resolve().parents[1] / "scripts/check-operator-request.py"
    return subprocess.run(
        [sys.executable, script, case], capture_output=True, text=True, check=False
    )


def test_operator_request_check_ignores_alias_from_a_sibling_function(tmp_path):
    result = check(
        tmp_path,
        """
def use_operator():
    from operator_client import Operator as Client
    return Client('https://localhost', None)

def use_local_client():
    class Client:
        pass
    client = Client()
    client.request = lambda: None
""",
    )
    assert result.returncode == 0, result.stdout


def test_operator_request_check_flags_a_recognized_local_operator(tmp_path):
    result = check(
        tmp_path,
        """
def use_operator():
    from operator_client import Operator as Client
    client = Client('https://localhost', None)
    client.request = lambda: None
""",
    )
    assert result.returncode == 1
    assert "use the real Core API" in result.stdout


def test_operator_request_check_finds_module_import_below_test(tmp_path):
    result = check(
        tmp_path,
        """
def use_operator():
    client = Client('https://localhost', None)
    client.request = lambda: None

from operator_client import Operator as Client
""",
    )
    assert result.returncode == 1
    assert "use the real Core API" in result.stdout
