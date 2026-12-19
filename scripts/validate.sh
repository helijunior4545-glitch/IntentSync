#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --test
cd contracts/integrity
cargo test --lib
cargo build --release --target wasm32-wasip2
wasm-tools validate target/wasm32-wasip2/release/intentsync_integrity.wasm
wasm-tools component wit target/wasm32-wasip2/release/intentsync_integrity.wasm
