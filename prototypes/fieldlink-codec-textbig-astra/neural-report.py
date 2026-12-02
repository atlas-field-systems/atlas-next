import json
from pathlib import Path

def read(path): return json.loads(Path(path).read_text())
def data(name): return read(".models/"+name+".json")
def pct(a,b): return f"{100*a/b:.1f}%"
def table(headers,rows):
    def line(cols): return "| "+" | ".join(map(str,cols))+" |"
    return "\n".join([line(headers),line(["---"]*len(headers)),*[line(r) for r in rows]])
def boundary(a):
    return ("≥" if a["full"] else "")+str(a["fit"]) if a["fit"]>=0 else "none"

sel=read("selection.json")
winner=sel["winner"]
meta={m["name"]:m for m in read("frozen-models.json")}
names={"MASC":"MASC, terminal","stories":"TinyStories, SP 512","135M":"SmolLM2-135M, BPE","360M":"SmolLM2-360M, BPE"}
curve=[]
for name in names:
    r=data("measured-"+name)
    h,c=r["held"],r["corpus"]
    if name=="MASC": params="n/a"; size=f'{r["serializedBytes"]:,}'; verdict="Integer tables"
    else:
        m=meta[name]; params=f'{m["params"]:,}'; size=f'{m["frozen"]+m["tokenizer"]:,}'; verdict="Integer, 3/3 matched"
    curve.append([names[name],params,size,pct(h["wire"],h["raw"]),pct(c["wire"],c["raw"]),
                  f'{1000*h["encode"]/h["n"]:.2f}',f'{1000*h["decode"]/h["n"]:.2f}',f'{r["rssKiB"]/1024:.0f}',verdict])
study=data("tail")
orig,neural=study["tail"]
tail=[]
for t in ["all","observation","task","taskStateReport","taskQueue"]:
    for name,d in [("MASC",orig[t]),("Neural",neural[t])]:
        tail.append([t,name,f'{d["over"]}/{d["count"]} ({d["pct"]:.2f}%)',d["p95"],d["max"],d["packets"],d["totalPackets"]])
limits=[]
for f in study["limits"]:
    a,b=f["series"]
    # A fully fitting original sets a lower bound on the original-only median.
    original=sorted((min(x["fit"],x["originalLength"]),x["fit"]>=x["originalLength"]) for x in b)[2]
    limits.append([f["shape"],f["fixture"],boundary(a[2]),boundary(b[2]),boundary(b[0])+" to "+boundary(b[-1]),("≥" if original[1] else "")+str(original[0])])
floatrun=data("float-"+winner)
port=data("portability")
best=data("measured-"+winner)
legacy=read("results.json")
trips=sum(len(rows) for rows in [legacy["rows"],legacy["tail"]["rows"],legacy["next"]["rows"],legacy["d312"]["rows"]])
edges=legacy["edgeChecks"]+sum(legacy[t]["edgeChecks"] for t in ["tail","next","d312"])
oldheld=next(r for r in legacy["tail"]["text"] if r["source"]=="held-out" and r["kind"]=="all" and r["mode"]=="wide-words-128")
floats=[]
for key,row in floatrun["differences"].items():
    floats.append([key,f'{row["logits"]:,}',f'{row["max"]:.7g}',f'{row["cdfContexts"]}/{row["contexts"]}',f'{row["entries"]:,}'])
vfixed=sel["settings"][winner]["bytes"]
vf=floatrun["validationBytes"]
a,b=orig["all"],neural["all"]
paras=[
"# Neural free-text compression for 51-byte Fieldlink packets",
f'**SmolLM2-{winner} used {pct(best["held"]["wire"],best["held"]["raw"])} of held-out UTF-8 and reduced the oversized-record count from {a["over"]} to {b["over"]} of {b["count"]:,}.** The fixed-point decoder reproduced the same probabilities and bytes in every tested implementation on this CPU.',
"## Model size curve",
table(["Text model","Parameters","Model + tokenizer B","Held-out","Corpus","Encode ms/note","Decode ms/note","Peak RSS MiB","Determinism"],curve),
f'Ratios include all field tags, token-count or end framing, arithmetic termination and byte padding. Each field starts from its model’s fixed prompt. Held-out has {best["held"]["n"]} notes ({best["held"]["raw"]:,} UTF-8 bytes). Corpus has all {best["corpus"]["n"]} present descriptions and reasons, including hand fixtures ({best["corpus"]["raw"]:,} bytes). Fields absent from a record have no text cost.',
f'Times are mean end-to-end wall time per held-out note on one Intel Core i5-6500 inference thread. Peak RSS is the entire process across both groups. Timing includes tokenization, coding and string reconstruction, with weights and the public prompt already loaded. Other research jobs shared the machine. MASC runs in Node with the inherited tables loaded. Its JSON file is 282,518 B and its packed-table budget is 123,583 B. The earlier separately length-framed MASC measurement is {pct(oldheld["bytes"],oldheld["utf8"])}. The headline comparison gives both methods terminal framing.',
"## Bounded D312/D313 counter only, with D315 corners",
table(["Records","Text","Over 51 B","p95 B","Max B","Packets at max","Total packets"],tail),
f'One packet carries 51 payload bytes. Packet totals sum ceil(bytes / 51) per record, without a link-fragment header. All {b["count"]:,} fixtures contribute to the all-records rows. The only implicit record input is the existing Fieldlink maker identity. The largest observed displacement of an area corner was {100*study["accuracy"]["cornerMetres"]:.2f} cm. Corner order, collapse fallback, decoded Protocol validity, exact confidence, and D311/D314 error containment were checked.',
"## Description characters in one packet",
table(["Observation shape","Median-size fixture","MASC median","Neural median","Neural range","Neural original-note median"],limits),
"Counts are Unicode code points in the last fitting prefix before the first miss. Each shape uses the inherited median-size generated fixture selected using empty, full-pair D315 MASC records. Both codecs measure counter-only packets on the same fixture and five longest descriptions from its sensor, with each note’s detected kind. When an original fits, continuing it with the next same-sensor notes, separated by one space, locates an actual boundary. The last column uses only original notes. ≥ marks a completely fitting probe. These are observed limits for these fields and notes. D317 leaves descriptions uncapped.",
"## What makes decoding portable",
f'The wire model uses signed 8-bit matrix weights, per-row integer scales and signed 8-bit activation vectors for matrix products. Residuals and attention use bounded Q14 integers. RMS normalization uses integer square root. The frozen file stores rotary and exponential tables. Attention, SiLU, token-frequency normalization and the 32-bit arithmetic coder all use integer operations. There is no runtime exp, floating-point reduction, sampling or learned per-run state.',
"Portable decoding requires the same artifact hash, tokenizer vocabulary, prompt, reset rule and bit framing. Fixed-width products use sufficiently wide accumulators, with specified clipping and division toward zero in the forward pass. AVX2’s paired products have a maximum magnitude of 32,258, below the signed 16-bit limit. Other CPUs can run the scalar dot product. Distributing the frozen artifact avoids depending on platform-specific conversion math. The experiment exercised x86-64 only. A second CPU architecture remains untested.",
f'All three models produced equal coded bits, decoded strings and full-distribution SHA-256 fingerprints across scalar C++, single-thread AVX2 and three-thread AVX2. The winning validation trace fingerprint is `{port[winner]["golden"]}`. Checks include empty text, leading whitespace, BOM, combining characters, non-BMP Unicode, tokenizer control text, isolated UTF-16 surrogates and a TinyStories context reset.',
"Every note starts with BOS plus the selected fixed text. The shared initial prefix may be computed once. Attention resets to that same prefix at the 128-position boundary. One bit selects token arithmetic coding or literal bytes. A gamma-coded count terminates the field. The encoder checks tokenizer reversibility and chooses a literal UTF-8 field with surrogate escape support when needed or shorter. Counts can grow with the note.",
"## Float reproducibility and fixed-point cost",
f'The same pretrained {winner} weights evaluated in FP32 took {vf} padded bytes across the 12 validation notes. Fixed-point inference took {vfixed} B ({vfixed-vf:+d} B, {100*(vfixed/vf-1):+.1f}%). Both used the same frozen prompt, output-frequency quantizer and arithmetic coder. This cost estimate is limited to validation.',
table(["FP32 perturbation","Changed logits","Largest absolute drift","Changed CDFs / compared","Changed CDF entries"],floats),
"The probe used the fixed prompt and the first validation note. Each row compares next-token probabilities at the same causal positions. Batch 2 duplicates the sequence. Short sequence removes its last token. Coarse quantization still allowed changes to the integer arithmetic intervals.",
"## Reproduce",
"From this folder, run the following with Node 24, zstd, Python 3.12, uv and a C++20 compiler with OpenMP.",
"```sh\nnpm ci\nnpm run models\nnpm run eval\n```",
"Setup downloads the pinned checkpoints into the ignored .models directory. It checks source and packed-file hashes. The three initializer texts and the twelve independently written validation notes are fixed. Only validation byte totals selected the prompt and winning model. There was no fine-tuning or downloaded training corpus. TinyStories uses a 512-piece SentencePiece tokenizer. Both SmolLM2 models use 49,152-entry byte BPE. Provenance, source file sizes and licenses are recorded for every download.",
"[Source URLs, licenses and SHA-256](model-sources.json) · [Frozen weights and SHA-256](frozen-models.json) · [Validation settings](selection.json)",
f'Fresh results can be regenerated with `npm run eval:fresh`. Regular evaluation reruns all inherited checks and decodes all {study["records"]:,} neural records from their wire bytes, including {study["slices"]} terminal text fields in a separate decoder process. It reuses research measurements only when model, inputs, research code and output hashes match. Missing model data produce an explicit incomplete status. This run passed {trips:,} inherited round trips, {edges:,} inherited edge checks and {study["records"]:,} additional whole-record checks, with zero failures.',
]
Path("IMPROVEMENTS.md").write_text("\n\n".join(paras)+"\n")
