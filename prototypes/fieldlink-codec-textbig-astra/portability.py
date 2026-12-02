"""Emit golden CDF fingerprints and field bits without sharing a live model instance."""
import hashlib
import json
import sys
from pathlib import Path
from neural import Fixed, cdf
name,kernel=sys.argv[1:3]
cfg=json.loads(Path("selection.json").read_text())["settings"][name]
model=Fixed(name,kernel)
model.start(cfg["prompt"])
inputs=["", "  tab\tand newline\n", "\ufeffcafé ⚓ 𐀀 e\u0301", "\ud800x\udfff", "<|endoftext|>", "水質と温度"]
# Exercise the first context-window reset with independently framed long input.
if name=="stories": inputs.append("a wet twig and a red leaf, "*55)

wires=[model.encode(text) for text in inputs]
for text,wire in zip(inputs,wires,strict=True):
    assert model.decode(wire+"000")==text
dist=model.start_cdf
digest=hashlib.sha256(dist.astype("<i4").tobytes())
pos=model.start_pos
for tok in model.tokens.encode("The footpath is quiet."):
    dist,pos=model.next(tok,pos)
    digest.update(dist.astype("<i4").tobytes())
print(json.dumps(dict(digest=digest.hexdigest(),wires=wires)))
