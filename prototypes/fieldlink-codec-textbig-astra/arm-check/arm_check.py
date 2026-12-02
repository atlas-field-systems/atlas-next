"""PROTOTYPE (#110). Cross-architecture determinism check for the fixed-point neural text coder.

Run from the folder above: .venv/bin/python arm-check/arm_check.py MODEL KERNEL OUT.json
Encodes every held-out note and every corpus note, decodes each back, and records the
wire bits plus a digest of the probability tables on a fixed sentence. Two machines agree
only if every wire and the digest are identical.
"""
import hashlib, json, sys, platform
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from neural import Fixed  # noqa: E402

name, kernel, out = sys.argv[1:4]
cfg = json.loads(Path("selection.json").read_text())["settings"][name]
notes = [l for l in Path("held-out.txt").read_text().splitlines() if l.strip() and not l.startswith("[")]
notes += [n for n in json.loads(Path(".models/encoded-corpus.json").read_text()) if n not in notes]
model = Fixed(name, kernel)
model.start(cfg["prompt"])
wires, failures = {}, []
for text in notes:
    wire = model.encode(text)
    wires[text] = wire
    if wire is not None and model.decode(wire + "000") != text: failures.append(text)
digest = hashlib.sha256(model.start_cdf.astype("<i4").tobytes())
pos = model.start_pos
for tok in model.tokens.encode("The footpath is quiet."):
    dist, pos = model.next(tok, pos)
    digest.update(dist.astype("<i4").tobytes())
Path(out).write_text(json.dumps(dict(model=name, kernel=kernel, machine=platform.machine(), system=platform.system(),
    digest=digest.hexdigest(), notes=len(notes), roundtrip_failures=failures, wires=wires), ensure_ascii=False))
print(name, kernel, platform.machine(), "notes", len(notes), "roundtrip failures", len(failures), "digest", digest.hexdigest()[:16])
