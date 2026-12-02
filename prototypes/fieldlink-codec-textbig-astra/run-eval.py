"""Legacy round trips, checked model measurements and fresh whole-record decodes."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT=Path(".models")
PY=".venv/bin/python"
ENV={**os.environ,"OMP_NUM_THREADS":"1","OPENBLAS_NUM_THREADS":"1"}
def run(*cmd):
    subprocess.run(cmd,check=True,env=ENV)
def sha(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()
def verify_models():
    manifest=json.loads(Path("model-sources.json").read_text())
    frozen=json.loads(Path("frozen-models.json").read_text())
    missing=[p for p in [PY,ROOT/"native.so",ROOT/"scalar.so"] if not Path(p).exists()]
    assets={Path(m["path"]):m["sha256"] for m in manifest}
    assets.update({ROOT/m["name"]/"frozen.bin":m["sha256"] for m in frozen})
    missing.extend(p for p in assets if not p.is_file())
    if missing:
        raise SystemExit("NEURAL STUDY INCOMPLETE. Missing model or runtime: "+", ".join(map(str,missing))+
                         ". Run sh setup-models.sh in this folder.")
    for path,digest in assets.items():
        if sha(path)!=digest: raise SystemExit(f"NEURAL STUDY INCOMPLETE. SHA-256 mismatch: {path}")
def signature(files):
    return {str(p):sha(p) for p in files}
inputs=[".models/input.json","fixed.cpp",".models/native.so",".models/scalar.so","neural.py","measure.py","record-study.ts","neural-wire.ts",
        "d312-study.ts","d312-codec.ts","neural-input.ts","realistic-corpus.ts","fields.py","selection.json","validation.txt",
        "requirements-neural.txt","validate-models.py","pack.py","float-risk.py","portability.py","check-portability.py",
        "model-sources.json","frozen-models.json","observation-notes.txt","failure-reasons.txt","held-out.txt"]
# Geometry and layout tables select the median fixtures used for capacity probes.
inputs=sorted(set(inputs) | {str(p) for p in Path(".").glob("*.ts")}
              | {"fitted.json","bound-indices.json","wide-model.json","compact-model.json","english-model.json","modern-model.json"})
def outputs(winner):
    return [ROOT/("measured-"+n+".json") for n in ["stories","135M","360M"]]+[
        ROOT/("float-"+winner+".json"), ROOT/"portability.json",ROOT/"encoded-corpus.json",ROOT/"encoded-prefixes.json"]
def seal(winner):
    (ROOT/"curve-cache.json").write_text(json.dumps({"inputs":signature(inputs),"outputs":signature(outputs(winner))},indent=2))

if __name__=="__main__":
    run("node","eval.ts")
    verify_models()
    run("node","neural-input.ts")
    run("node","measure-masc.ts")
    winner=json.loads(Path("selection.json").read_text())["winner"]
    previous=json.loads((ROOT/"curve-cache.json").read_text()) if (ROOT/"curve-cache.json").exists() else {}
    cached=(previous.get("inputs")==signature(inputs)
        and all(p.is_file() for p in outputs(winner)) and previous.get("outputs")==signature(outputs(winner)))
    if cached and "--fresh" not in sys.argv:
        print("Using hash-verified model curves and encoded fields. Decoding whole records afresh.",flush=True)
    else:
        for name in ["stories","135M","360M"]: run(PY,"measure.py",name)
        run(PY,"float-risk.py",winner)
        run(PY,"check-portability.py")
        run("node","record-study.ts","--prepare-prefixes")
        seal(winner)
    run("node","record-study.ts")
    run(PY,"neural-report.py")
