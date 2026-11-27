"""PROTOTYPE runner: python3 simulations/PROTOTYPE-scenario-api/run.py [lost_drone|faulty_drone]"""

import importlib
import sys
from pathlib import Path

here = Path(__file__).parent
sys.path[:0] = [str(here), str(here / "scenarios")]

import sim  # noqa: E402

names = sys.argv[1:] or ["lost_drone", "faulty_drone"]
results = [sim.run(getattr(importlib.import_module(n), n)) for n in names]
sys.exit(0 if all(results) else 1)
