"""Select a model and prompt solely on the separate validation file."""
import json
from pathlib import Path
import sys
import time
from neural import Fixed

PROMPTS = ["", "Field log:\n", "Notes from the site inspection:\nDrain cover loose near the footpath.\nShade cloth torn at the nursery entrance.\n"]
def trial(name):
    model = Fixed(name)
    notes = Path("validation.txt").read_text().splitlines()
    rows=[]
    for prompt in PROMPTS:
        model.start(prompt)
        start=time.perf_counter()
        wires = [model.encode(s) for s in notes]
        enc=time.perf_counter()-start
        start=time.perf_counter()
        assert [model.decode(w) for w in wires]==notes
        dec=time.perf_counter()-start
        row=dict(name=name,prompt=prompt,bytes=sum((len(w)+7)//8 for w in wires),encode=enc,decode=dec)
        print(row,flush=True)
        rows.append(row)
    model.close()
    return rows
if __name__=="__main__":
    trials=[r for name in ["stories","135M","360M"] for r in trial(name)]
    by_model={name:min((r for r in trials if r["name"]==name),key=lambda r:r["bytes"]) for name in ["stories","135M","360M"]}
    selection=dict(trials=trials,settings=by_model,winner=min(by_model,key=lambda n:by_model[n]["bytes"]))
    Path("selection.json").write_text(json.dumps(selection,indent=2)+"\n")
