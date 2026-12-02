"""PROTOTYPE (#110). Compare this machine's neural coder against another machine's output.

Run from the folder above: .venv/bin/python arm-check/arm_compare.py MODEL KERNEL LOCAL.json GOLDEN.json
Checks the probability digest, compares every wire bit string, and decodes every golden wire
with this machine's model, which must return the original note.
"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from neural import Fixed  # noqa: E402

name, kernel, local_path, golden_path = sys.argv[1:5]
local, golden = (json.loads(Path(p).read_text()) for p in (local_path, golden_path))
cfg = json.loads(Path("selection.json").read_text())["settings"][name]
model = Fixed(name, kernel)
model.start(cfg["prompt"])
wire_mismatch = [t for t in golden["wires"] if local["wires"].get(t) != golden["wires"][t]]
decode_failures = [t for t, w in golden["wires"].items() if w is not None and model.decode(w + "000") != t]
print(json.dumps(dict(model=name, local=f'{local["machine"]}/{local["kernel"]}', golden=f'{golden["machine"]}/{golden["kernel"]}',
    digest_match=local["digest"] == golden["digest"], notes=len(golden["wires"]), wire_mismatches=len(wire_mismatch),
    cross_decode_failures=len(decode_failures), first_mismatches=wire_mismatch[:3]), ensure_ascii=False))
