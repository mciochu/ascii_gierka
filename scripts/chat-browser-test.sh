#!/usr/bin/env bash
# Run browser tests without altering the installed game or user saves.
set -euo pipefail
export LD_LIBRARY_PATH="${HOME}/.local/playwright-libs/usr/lib/x86_64-linux-gnu:${HOME}/.local/chrome-libs/usr/lib/x86_64-linux-gnu:${HOME}/.local/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
if [[ -z "${PLAYWRIGHT_MODULE:-}" ]]; then
  candidate="$(find "$HOME/.npm/_npx" -path '*/node_modules/playwright/package.json' -print -quit 2>/dev/null || true)"
  if [[ -n "$candidate" ]]; then export PLAYWRIGHT_MODULE="$(dirname "$candidate")"; fi
fi
exec node "$(dirname "$0")/chat-browser-test.mjs" "$@"
