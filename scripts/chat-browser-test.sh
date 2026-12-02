#!/usr/bin/env bash
# Run browser tests without altering the installed game or user saves.
set -euo pipefail
export LD_LIBRARY_PATH="${HOME}/.local/playwright-libs/usr/lib/x86_64-linux-gnu:${HOME}/.local/chrome-libs/usr/lib/x86_64-linux-gnu:${HOME}/.local/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
if [[ -z "${PLAYWRIGHT_MODULE:-}" ]]; then
  candidate="$(find "$HOME/.npm/_npx" -path '*/node_modules/playwright/package.json' -print -quit 2>/dev/null || true)"
  if [[ -n "$candidate" ]]; then export PLAYWRIGHT_MODULE="$(dirname "$candidate")"; fi
fi
root="$(cd "$(dirname "$0")/.." && pwd)"
runner="$root/scripts/chat-browser-test.mjs"
if [[ "${1:-}" == multiplayer ]]; then runner="$root/scripts/test-multiplayer-browser.mjs"; shift; fi
if [[ "${1:-}" == match ]]; then runner="$root/scripts/test-network-match-browser.mjs"; shift; fi
export DOMINIUM_TEST_OUTPUT="${DOMINIUM_TEST_OUTPUT:-$HOME/services/ascii_gierka/staging/chat-test-results}"
if [[ -z "${DOMINIUM_URL:-}" ]]; then
  export DIST_DIR="${DIST_DIR:-$HOME/services/ascii_gierka/current/dist}"
  [[ -f "$DIST_DIR/index.html" ]] || { echo "Set DIST_DIR to a built game directory"; exit 1; }
  port="${DOMINIUM_TEST_PORT:-4399}"
  export DOMINIUM_URL="http://127.0.0.1:$port/dominium/"
  mkdir -p "$DOMINIUM_TEST_OUTPUT"
  PORT="$port" HOST=127.0.0.1 node "$root/bin/serve.mjs" >"$DOMINIUM_TEST_OUTPUT/server.log" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true' EXIT
  ready=0
  for i in {1..30}; do
    kill -0 "$pid" 2>/dev/null || { cat "$DOMINIUM_TEST_OUTPUT/server.log"; exit 1; }
    if [[ -f "$DOMINIUM_TEST_OUTPUT/server.log" ]] && grep -q '^DOMINIUM static server on ' "$DOMINIUM_TEST_OUTPUT/server.log" && curl -fsS "$DOMINIUM_URL" >/dev/null; then
      ready=1
      break
    fi
    sleep 0.2
  done
  if (( ! ready )); then cat "$DOMINIUM_TEST_OUTPUT/server.log"; exit 1; fi
  node "$runner" "$@"
else
  exec node "$runner" "$@"
fi
