# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["numpy==2.3.5"]
# ///
"""Fetch and pack the fixed Apache-2.0 HuggingFaceTB/SmolLM2-360M profile."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

import numpy as np

HERE = Path(__file__).resolve().parent
PROFILE = json.loads((HERE / "neural/profile.json").read_text())
SOURCE = "https://huggingface.co/HuggingFaceTB/SmolLM2-360M/resolve/" + PROFILE["revision"]


def verify(path, expected):
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != expected:
        raise ValueError(f"{path.name} SHA-256 {digest}, expected {expected}")


def pack(directory):
    cfg = json.loads((directory / "config.json").read_text())
    raw = directory / "model.safetensors"
    with raw.open("rb") as stream:
        length, = struct.unpack("<Q", stream.read(8))
        header = json.loads(stream.read(length))

    dims = [cfg[key] for key in ("hidden_size", "intermediate_size", "num_hidden_layers",
                                 "num_attention_heads", "num_key_value_heads", "vocab_size")]
    width, _, layers, heads, _, _ = dims
    head = width // heads
    window, q = 128, 16384
    names = ("input_layernorm", "self_attn.q_proj", "self_attn.k_proj", "self_attn.v_proj",
             "self_attn.o_proj", "post_attention_layernorm", "mlp.gate_proj", "mlp.up_proj", "mlp.down_proj")
    with (directory / "frozen.bin").open("wb") as out:
        def write(values, dtype="<i4"):
            np.asarray(values, dtype=dtype).tofile(out)

        write([*dims, window, 0, round(1e-5 * q**2), round(q / head**0.5)])
        angles = np.arange(window)[:, None] / cfg["rope_theta"] ** (np.arange(0, head, 2) / head)
        write(np.rint(q * np.cos(angles)))
        write(np.rint(q * np.sin(angles)))
        write(np.rint(2**24 * np.exp(-np.arange(5121) / 256)))

        for name in ["embed_tokens", "norm", *(f"layers.{i}.{part}" for i in range(layers) for part in names)]:
            tensor = header["model." + name + ".weight"]
            assert tensor["dtype"] == "BF16"
            data = np.memmap(raw, mode="r", dtype="<u2", offset=8 + length + tensor["data_offsets"][0],
                             shape=tuple(tensor["shape"]))
            def floats(batch):
                return (batch.astype(np.uint32) << 16).view(np.float32)

            if data.ndim == 1:
                write(np.rint(floats(data) * q))
                continue
            # The format puts all row scales before any signed weights. Bound temporary memory.
            scales = []
            for start in range(0, len(data), 1024):
                batch = floats(data[start:start+1024])
                peak = np.max(np.abs(batch), axis=1).astype(np.float64)
                scales.append(np.maximum(1, np.rint(peak * 2**24 / 127)))
                write(scales[-1])
            for i, scale in enumerate(scales):
                batch = floats(data[i*1024:(i+1)*1024])
                write(np.clip(np.rint(batch * (2**24 / scale[:, None])), -127, 127), "i1")


def fetch(destination):
    destination.mkdir(parents=True, exist_ok=True)
    artifacts = {"frozen.bin": PROFILE["frozen"], "tokenizer.json": PROFILE["files"]["tokenizer.json"]}
    if all((destination / name).exists() for name in artifacts):
        for name, digest in artifacts.items():
            verify(destination / name, digest)
        print("Verified cached neural profile")
        return
    with tempfile.TemporaryDirectory(dir=destination) as tmp:
        work = Path(tmp)
        for name, digest in PROFILE["files"].items():
            subprocess.run(["curl", "-fLsS", "--retry", "3", "-o", work / name, SOURCE + "/" + name], check=True)
            verify(work / name, digest)
        pack(work)
        verify(work / "frozen.bin", PROFILE["frozen"])
        for name in artifacts:
            (work / name).replace(destination / name)
    print(f"Verified neural profile in {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, default=HERE / ".model")
    fetch(parser.parse_args().directory)
