"""Rebuild static text tables solely from the pinned MASC 500K text release."""
import collections
import hashlib
import itertools
import json
import pathlib
import re
import sys
import zipfile

SOURCE = 'https://github.com/nancyide/anc-website/releases/download/datasets-2026-09-25/masc_500k_texts.zip'
SHA256 = '0c3f1fd3314ee5ec09830d6f6b217c19a6899d1cabd22c42264578c3348b2d01'
archive = pathlib.Path(sys.argv[1])
assert hashlib.sha256(archive.read_bytes()).hexdigest() == SHA256
with zipfile.ZipFile(archive) as corpus:
    documents = [' '.join(corpus.read(name).decode('utf-8-sig').split()).encode()
                 for name in sorted(corpus.namelist()) if name.endswith('.txt')]

def old_group(byte):
    lower = byte | 32
    return lower - 96 if 97 <= lower <= 122 else (0 if byte == 32 else 27)

# Match the older algorithm and context count to isolate the corpus change.
legacy_rows = collections.defaultdict(lambda: [1] * 97)
legacy_pairs = collections.Counter()
for data in documents:
    history = 27 * 28 + 27
    for byte in data:
        symbol = byte - 32 if 32 <= byte <= 126 else 95
        legacy_rows[history % 28][symbol] += 1
        legacy_rows[history + 28][symbol] += 1
        legacy_pairs[history] += 1
        history = (history % 28) * 28 + old_group(byte)
pairs = [key for key, _ in legacy_pairs.most_common(96)]
legacy = []
for key in [*range(28), *(key + 28 for key in pairs)]:
    row = legacy_rows[key]
    row[96] += max(1, sum(row) // 64)
    scale = max(1, sum(row) / 3800)
    legacy.append([max(1, round(value / scale)) for value in row])

ALPHABET = ' abcdefghijklmnopqrstuvwxyz.,:;!?-_/()[]\'"+=%#@'
DIGIT, ESC, EOS, WORD = range(len(ALPHABET), len(ALPHABET) + 4)
GROUPS = 30
START = 29
TOTAL = 4096
word_pattern = re.compile(rb'[A-Za-z]+')
word_counts = collections.Counter()
for data in documents:
    word_counts.update(match[0] for match in word_pattern.finditer(data)
                       if 3 <= len(match[0]) <= 18 and match[0].islower())
words = [word for word, _ in word_counts.most_common(384)]
word_set = set(words)

def group(byte):
    lower = byte | 32
    if 97 <= lower <= 122:
        return lower - 96
    if byte == 32:
        return 0
    return 27 if 48 <= byte <= 57 else 28

def model_counts(tokenize, max_order=3):
    counts = collections.defaultdict(collections.Counter)
    cases = [collections.Counter() for _ in range(4)]
    for data in documents:
        tokens = {m.start(): m[0] for m in word_pattern.finditer(data) if m[0] in word_set} if tokenize else {}
        history = [START] * max_order
        previous_upper = False
        previous_byte = 32
        i = 0
        while i < len(data):
            byte = data[i]
            token = tokens.get(i)
            if token:
                symbol = WORD
            elif 48 <= byte <= 57:
                symbol = DIGIT
            else:
                char = chr(byte | 32) if 65 <= byte <= 90 else chr(byte)
                symbol = ALPHABET.find(char)
                if symbol < 0:
                    symbol = ESC
                if 1 <= symbol <= 26:
                    case_context = 0 if i == 0 else 1 if previous_upper else 2 if previous_byte == 32 else 3
                    cases[case_context][65 <= byte <= 90] += 1
            key = 0
            for order, value in enumerate(reversed(history), 1):
                key += value * GROUPS ** (order - 1)
                counts[order, key][symbol] += 1
            counts[0, 0][symbol] += 1
            consumed = token or bytes([byte])
            history.extend(map(group, consumed))
            history = history[-max_order:]
            previous_byte = consumed[-1]
            previous_upper = 65 <= previous_byte <= 90
            i += len(consumed)
    return counts, [max(16, min(TOTAL - 16, round(TOTAL * (row[True] + 1) / (row.total() + 2)))) for row in cases]

def cdf(weights, capped=True):
    total = sum(weights)
    probabilities = [weight / total for weight in weights]
    peak = max(probabilities)
    if capped and peak > 0.87:
        mix = (peak - 0.87) / (peak - 1 / len(weights))
        probabilities = [(1 - mix) * value + mix / len(weights) for value in probabilities]
    frequencies = [1 + int((TOTAL - len(weights)) * value) for value in probabilities]
    frequencies[probabilities.index(max(probabilities))] += TOTAL - sum(frequencies)
    return list(itertools.accumulate(frequencies, initial=0))

def pack(counts, cases, rows, tokenize):
    alphabet_size = WORD + int(tokenize)
    ranked = sorted((k for k in counts if k[0] >= 2), key=lambda k: (-counts[k].total(), k))
    keys = sorted([*((1, i) for i in range(GROUPS)), *ranked[:rows - GROUPS]])
    base = cdf([counts[0, 0][i] + 4 for i in range(alphabet_size)])
    compiled = {(0, 0): base}
    # Interpolate using lower-order priors. An EOS floor reflects short standalone fields.
    for order, key in keys:
        suffix = key % GROUPS ** (order - 1)
        parent = (order - 1, suffix)
        if parent not in compiled:
            parent = (1, key % GROUPS)
        prior = compiled[parent]
        source = counts[order, key]
        occurrences = source.total()
        weights = [source[i] + 0.65 + 28 * (prior[i + 1] - prior[i]) / TOTAL
                   for i in range(alphabet_size)]
        weights[EOS] += occurrences / 80 + 0.5
        compiled[order, key] = cdf(weights)
    return dict(keys=[(order - 2) * GROUPS ** 2 + key for order, key in keys[GROUPS:]],
                rows=[compiled[key] for key in keys], case=cases,
                **(dict(words=[word.decode() for word in words],
                        wordCdf=cdf([word_counts[word] for word in words], False)) if tokenize else {}))

chars, char_cases = model_counts(False)
tokens, token_cases = model_counts(True)
table = dict(source=SOURCE, sha256=SHA256, documents=len(documents),
             bytes=sum(map(len, documents)), alphabet=ALPHABET, legacy=dict(pairs=pairs, frequencies=legacy),
             small=pack(chars, char_cases, 310, False), large=pack(chars, char_cases, 1290, False),
             words=pack(tokens, token_cases, 1210, True))
pathlib.Path(__file__).with_name('modern-model.json').write_text(json.dumps(table, separators=(',', ':')) + '\n')

# A sparse row codes a few strong predictions plus a backoff symbol. Keeping
# only observed continuations makes longer contexts fit the same flash budget.
def sparse(counts, cases, tokenize):
    base = pack(counts, cases, GROUPS, tokenize)
    limit = 128 * 1024
    word_bytes = 0
    if tokenize:
        word_bytes = sum(map(len, words)) + 4 * len(words) + 2
        word_bytes += 2 * (len(words) - 1)
    cost = len(ALPHABET) + 8 + 2 * sum(len(row) - 2 for row in base['rows']) + word_bytes
    candidates = []
    for (order, key), occurrences in counts.items():
        if order < 2 or occurrences.total() < 6:
            continue
        # Keep up to eight likely continuations. Give unseen text a backoff
        # chance even when every training occurrence had the same next symbol.
        top = [(symbol, n) for symbol, n in occurrences.most_common(8) if n >= 2]
        coverage = sum(n for _, n in top)
        if not coverage:
            continue
        total = occurrences.total()
        backoff = total - coverage + max(2, 0.07 * total, len(occurrences) / 2)
        weights = [n for _, n in top] + [backoff]
        width = sum(weights)
        intervals = list(itertools.accumulate(round(weight * (256 - len(weights)) / width) + 1
                                             for weight in weights[:-1]))
        code = (order - 2) * GROUPS ** 5 + key
        # Favor frequent, predictable higher-order contexts per stored byte.
        gain = coverage * (1 + 0.25 * (order - 2)) / (7 + 2 * len(top))
        candidates.append((gain, code, [symbol for symbol, _ in top], intervals))
    selected = []
    for _, key, symbols, intervals in sorted(candidates, key=lambda c: (-c[0], c[1])):
        row_bytes = 7 + 2 * len(symbols)
        if cost + row_bytes > limit - 2:
            continue
        cost += row_bytes
        selected.append((key, symbols, intervals))
    selected.sort()
    return dict(base, sparse=selected, maxOrder=5)

compact = {}
for mode, tokenize in [('sparse-128', False), ('sparse-words-128', True)]:
    counts, cases = model_counts(tokenize, 5)
    compact[mode] = sparse(counts, cases, tokenize)
pathlib.Path(__file__).with_name('compact-model.json').write_text(json.dumps(compact, separators=(',', ':')) + '\n')

# Trade context rows for a wider static vocabulary under the same budget.
words = [word for word, _ in word_counts.most_common(1792)]
word_set = set(words)
wide_counts, wide_cases = model_counts(True)
wide = pack(wide_counts, wide_cases, 1000, True)
pathlib.Path(__file__).with_name('wide-model.json').write_text(json.dumps(wide, separators=(',', ':')) + '\n')
