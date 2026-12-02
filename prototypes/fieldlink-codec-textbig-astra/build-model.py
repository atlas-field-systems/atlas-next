"""Build the checked-in model from the pinned English source; never reads eval data."""
import collections
import hashlib
import json
import pathlib
import re
import sys

raw = pathlib.Path(sys.argv[1]).read_bytes()
assert hashlib.sha256(raw).hexdigest() == '49a0b2726606e1290ac03a63978fa1dd1bd38a8d805704d98265f393533ea094'
body = re.split(r'^\*\*\* (?:START|END) OF .*?\*\*\*\s*$', raw.decode('utf-8-sig'), flags=re.M)[1]
body = ' '.join(body.split())
data = body.encode()

# Contexts are case-folded letters, spaces, or other. The 96 most frequent
# pairs have their own distribution; all other pairs use the previous character.
def context(b):
    lower = b | 32
    return lower - 96 if 97 <= lower <= 122 else (0 if b == 32 else 27)

history = [27, 27] + [context(b) for b in data]
pairs = [a * 28 + b for a, b in zip(history, history[1:])]
top = [k for k, _ in collections.Counter(pairs[:-1]).most_common(96)]
rows = [[1] * 97 for _ in range(28 + len(top))]
index = {k: i + 28 for i, k in enumerate(top)}
for i, b in enumerate(data):
    symbol = b - 32 if 32 <= b <= 126 else 95
    rows[history[i + 1]][symbol] += 1
    if pairs[i] in index:
        rows[index[pairs[i]]][symbol] += 1
# EOS is also plausible after any printable character. The stream uses one EOS per field.
for row in rows:
    row[96] += max(1, sum(row) // 64)
    scale = max(1, sum(row) / 3800)
    row[:] = [max(1, round(n / scale)) for n in row]
    assert sum(row) < 4096
# Repeatedly merge the most frequent adjacent ASCII token pair.
tokens = list(data)
pieces = {i: chr(i) for i in range(128)}
fragments = []
for token in range(256, 383):
    counts = collections.Counter((a,b) for a,b in zip(tokens,tokens[1:]) if a in pieces and b in pieces)
    pair = counts.most_common(1)[0][0]
    pieces[token] = pieces[pair[0]] + pieces[pair[1]]
    fragments.append(pieces[token])
    merged = []
    i = 0
    while i < len(tokens):
        if i + 1 < len(tokens) and (tokens[i], tokens[i+1]) == pair:
            merged.append(token)
            i += 2
        else:
            merged.append(tokens[i])
            i += 1
    tokens = merged
pathlib.Path(__file__).with_name('english-model.json').write_text(json.dumps(
    dict(pairs=top, frequencies=rows, fragments=fragments), separators=(',', ':')) + '\n')
