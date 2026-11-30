#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

command -v cargo >/dev/null 2>&1 || {
  echo "Rust/Cargo is required to build the DOMINIUM simulation engine." >&2
  exit 2
}

rustup target list --installed | grep -qx 'wasm32-unknown-unknown' || rustup target add wasm32-unknown-unknown

cargo build --locked --release --target wasm32-unknown-unknown --manifest-path rust-engine/Cargo.toml
mkdir -p public/wasm
install -m 0644 rust-engine/target/wasm32-unknown-unknown/release/dominium_engine.wasm public/wasm/dominium_engine.wasm

echo "Built public/wasm/dominium_engine.wasm ($(wc -c < public/wasm/dominium_engine.wasm) bytes)"