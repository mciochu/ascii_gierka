#!/usr/bin/env bash
set -Eeuo pipefail
if command -v cc >/dev/null 2>&1; then
  exec cc "$@"
fi
if [[ -x "$HOME/.local/bin/cc" ]]; then
  exec "$HOME/.local/bin/cc" "$@"
fi
echo "Rust host linker missing: install build-essential (cc/gcc) or configure a local linker." >&2
exit 127