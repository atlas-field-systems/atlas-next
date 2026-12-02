#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p .models
export UV_CACHE_DIR="$PWD/.models/uv"
uv venv --python 3.12 --allow-existing .venv
uv pip install --python .venv/bin/python -r requirements-neural.txt
.venv/bin/python fetch-models.py
OPENBLAS_NUM_THREADS=1 .venv/bin/python pack.py
c++ -std=c++20 -O3 -march=native -fopenmp -shared -fPIC fixed.cpp -o .models/native.so
c++ -std=c++20 -O2 -fno-tree-vectorize -fopenmp -shared -fPIC fixed.cpp -o .models/scalar.so
