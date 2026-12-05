#!/bin/sh
set -eu

cd "$(dirname "$0")"
cargo build --locked --release --target wasm32-unknown-unknown --target-dir target
wasm=target/wasm32-unknown-unknown/release/fieldlink_inference.wasm

if [ "${1:-}" = --check ]; then
  cmp "$wasm" ../inference.wasm
else
  cp "$wasm" ../inference.wasm
  chmod 644 ../inference.wasm
fi
