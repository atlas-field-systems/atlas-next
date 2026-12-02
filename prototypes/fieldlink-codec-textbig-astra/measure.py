import hashlib
import json
from pathlib import Path
import resource
import sys
from time import perf_counter
from neural import Fixed

def run(name):
    sets=json.loads(Path(".models/input.json").read_text())
    cfg=json.loads(Path("selection.json").read_text())
    validation=set(Path("validation.txt").read_text().splitlines())
    assert validation.isdisjoint(sets["held"]+sets["corpus"])
    assert not any(note and note in cfg["settings"][name]["prompt"] for note in sets["held"]+sets["corpus"])
    model=Fixed(name)
    model.start(cfg["settings"][name]["prompt"])
    rows={}
    payloads={}
    for group,notes in sets.items():
        start=perf_counter()
        wires=[model.encode(text) for text in notes]
        enc=perf_counter()-start
        start=perf_counter()
        # Reverse the order so no decode receives the preceding encoder's history.
        for text,wire in zip(reversed(notes),reversed(wires),strict=True):
            assert model.decode(wire)==text
        dec=perf_counter()-start
        rows[group]=dict(n=len(notes),raw=sum(len(t.encode("utf8")) for t in notes),wire=sum((len(w)+7)//8 for w in wires),
                         encode=enc,decode=dec,literal=sum(w.startswith("1") for w in wires))
        print(name,group,rows[group],flush=True)
        if group=="corpus": payloads.update(zip(notes,wires))
    rows["rssKiB"]=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rows["name"]=name
    model.close()
    Path(".models/measured-"+name+".json").write_text(json.dumps(rows))
    if cfg["winner"]==name:
        Path(".models/encoded-corpus.json").write_text(json.dumps(payloads))

if __name__=="__main__":
    run(sys.argv[1])
