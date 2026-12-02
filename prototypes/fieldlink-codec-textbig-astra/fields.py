"""JSON-array filter on stdin/stdout. Both ends start each note from the fixed public prompt."""
import json
import sys
from pathlib import Path
from neural import Fixed
cfg=json.loads(Path("selection.json").read_text())
name=cfg["winner"]
model=Fixed(name)
model.start(cfg["settings"][name]["prompt"])
items=json.load(sys.stdin)
action=sys.argv[1]
if action=="prefixes":
    out=model.encode_prefixes(items)
elif action=="encode":
    out=[model.encode(t) for t in items]
elif action=="decode":
    out=[model.decode(bits) for bits in items]
else:
    raise ValueError(action)
json.dump(out,sys.stdout,ensure_ascii=True)
