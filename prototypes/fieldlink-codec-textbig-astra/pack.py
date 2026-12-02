"""Create immutable little-endian integer model artifacts from the pinned upstream files."""
import hashlib
import json
import pathlib
import struct
import sys
import numpy as np

Q = 16384
ROOT = pathlib.Path(".models")

def tensors(name):
    path = ROOT / name
    if name == "stories":
        raw = path / "stories260K.bin"
        d, ff, n, heads, kv, vocab, _ = np.fromfile(raw, "<i4", count=7)
        data = np.memmap(raw, mode="r", offset=28, dtype="<f4")
        pos = 0
        def take(shape):
            nonlocal pos
            size = int(np.prod(shape))
            out = data[pos:pos+size].reshape(shape)
            pos += size
            return out
        shapes = [(vocab,d),(n,d),(n,d,d),(n,kv*d//heads,d),(n,kv*d//heads,d),(n,d,d),
                  (n,d),(n,ff,d),(n,d,ff),(n,ff,d),(d,)]
        emb, attnorm, qw, kw, vw, ow, ffnorm, gate, down, up, norm = map(take, shapes)
        layers = [(attnorm[i],qw[i],kw[i],vw[i],ow[i],ffnorm[i],gate[i],up[i],down[i]) for i in range(n)]
        return [int(x) for x in [d,ff,n,heads,kv,vocab]], 10000, True, emb, norm, layers
    cfg = json.loads((path / "config.json").read_text())
    raw = path / "model.safetensors"
    with raw.open("rb") as f:
        length, = struct.unpack("<Q", f.read(8))
        header = json.loads(f.read(length))
    def get(key):
        item = header["model."+key+".weight"]
        typ = item["dtype"]
        return np.memmap(raw, mode="r", dtype={"BF16":"<u2","F32":"<f4","F16":"<f2"}[typ],
            offset=8+length+item["data_offsets"][0], shape=tuple(item["shape"]))
    dims = [cfg[k] for k in ["hidden_size","intermediate_size","num_hidden_layers","num_attention_heads","num_key_value_heads","vocab_size"]]
    names = ["input_layernorm","self_attn.q_proj","self_attn.k_proj","self_attn.v_proj","self_attn.o_proj",
             "post_attention_layernorm","mlp.gate_proj","mlp.up_proj","mlp.down_proj"]
    layers = [[get(f"layers.{i}.{k}") for k in names] for i in range(dims[2])]
    return dims, cfg["rope_theta"], False, get("embed_tokens"), get("norm"), layers

def floats(x):
    if x.dtype == np.uint16:
        return (x.astype(np.uint32) << 16).view(np.float32)
    return np.asarray(x, dtype=np.float32)

def pack(name):
    dims, theta, interleaved, emb, final, layers = tensors(name)
    d, ff, n, heads, kv, vocab = dims
    window = 128
    output = ROOT / name / "frozen.bin"
    with output.open("wb") as f:
        def write(x, dtype):
            np.asarray(x, dtype=dtype).tofile(f)
        def weight(x):
            a = floats(x)
            if a.ndim == 1:
                write(np.rint(a*Q), "<i4")
                return
            scales = np.maximum(1, np.rint(np.max(np.abs(a),axis=1).astype(np.float64) * 2**24/127))
            write(scales,"<i4")
            write(np.clip(np.rint(a*(2**24/scales[:,None])), -127,127), "i1")
        write([*dims,window,int(interleaved),round(1e-5*Q**2),round(Q/(d//heads)**0.5)],"<i4")
        angle = np.arange(window)[:,None] / theta**(np.arange(0,d//heads,2)/(d//heads))
        write(np.rint(Q*np.cos(angle)),"<i4")
        write(np.rint(Q*np.sin(angle)),"<i4")
        write(np.rint((1<<24)*np.exp(-np.arange(5121)/256)),"<i4")
        weight(emb)
        weight(final)
        for layer in layers:
            for x in layer:
                weight(x)
    params = emb.size+final.size+sum(x.size for layer in layers for x in layer)
    with output.open("rb") as f:
        sha = hashlib.file_digest(f,"sha256").hexdigest()
    tok = ROOT/name/("tok512.model" if name=="stories" else "tokenizer.json")
    print(name,params,output.stat().st_size,sha,flush=True)
    return dict(name=name, params=int(params), frozen=output.stat().st_size, tokenizer=tok.stat().st_size, sha256=sha)

if __name__ == "__main__":
    rows = [pack(name) for name in sys.argv[1:] or ["stories","135M","360M"]]
    dst = pathlib.Path("frozen-models.json")
    if dst.exists() and rows != json.loads(dst.read_text()):
        raise RuntimeError("different frozen artifact; use the recorded build environment")
    dst.write_text(json.dumps(rows,indent=2)+"\n")
