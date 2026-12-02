"""Fetch only public, revision-pinned data. Run from this prototype directory."""
import hashlib
import json
import pathlib
import subprocess
from concurrent.futures import ThreadPoolExecutor

root = pathlib.Path(".models")
root.mkdir(exist_ok=True)
models = {
    "stories": ("karpathy/tinyllamas", "0bd21da7698eaf29a0d7de3992de8a46ef624add", "MIT", ["stories260K/stories260K.bin", "stories260K/tok512.model"]),
    "135M": ("HuggingFaceTB/SmolLM2-135M", "93efa2f097d58c2a74874c7e644dbc9b0cee75a2", "Apache-2.0", ["model.safetensors", "config.json", "tokenizer.json"]),
    "360M": ("HuggingFaceTB/SmolLM2-360M", "f8027fd0eaeea54caa13c31d31b9fdc459c38b49", "Apache-2.0", ["model.safetensors", "config.json", "tokenizer.json"]),
}
manifest = pathlib.Path("model-sources.json")
expected = {row["url"]: row["sha256"] for row in json.loads(manifest.read_text())} if manifest.exists() else {}

def fetch(job):
    name, repo, revision, license_name, filename = job
    url = f"https://huggingface.co/{repo}/resolve/{revision}/{filename}"
    dst = root / name / pathlib.Path(filename).name
    dst.parent.mkdir(exist_ok=True)
    if not dst.exists():
        tmp = dst.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", tmp], check=True)
        tmp.replace(dst)
    with dst.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    if expected and digest != expected.get(url):
        raise ValueError(f"hash mismatch: {dst}")
    return dict(path=str(dst), url=url, license=license_name, bytes=dst.stat().st_size, sha256=digest)

if __name__ == "__main__":
    jobs = [(name, repo, rev, lic, f) for name, (repo, rev, lic, files) in models.items() for f in files]
    with ThreadPoolExecutor(4) as pool:
        rows = list(pool.map(fetch, jobs))
    manifest.write_text(json.dumps(rows, indent=2) + "\n")
