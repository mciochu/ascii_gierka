#!/usr/bin/env bash
set -uo pipefail

BASE="/home/ubuntu/services/ascii_gierka"
mkdir -p "$BASE/logs" "$BASE/staging" "$BASE/releases"
exec 9>"$BASE/logs/watch.lock"
if ! flock -n 9; then
  echo "[$(date -Is)] Another DOMINIUM watcher is already running."
  exit 0
fi

server_pid=""
server_fingerprint=""
stop_server() {
  if [[ -n "$server_pid" ]] && kill -0 "$server_pid" 2>/dev/null; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  server_pid=""
  server_fingerprint=""
}
start_server() {
  [[ -s "$BASE/current/dist/index.html" ]] || return 0
  local entry="$BASE/current/bin/serve.mjs"
  [[ -s "$entry" ]] || entry="$BASE/bin/serve.mjs"
  local fingerprint
  fingerprint="$(cat "$BASE/current/COMMIT" 2>/dev/null || true):$(sha256sum "$(dirname "$entry")/"*.mjs | awk '{print $1}' | sha256sum | awk '{print $1}')"
  if [[ -n "$server_pid" ]] && kill -0 "$server_pid" 2>/dev/null; then
    if [[ "$fingerprint" == "$server_fingerprint" ]]; then return 0; fi
    echo "[$(date -Is)] Backend changed; restarting lobby service."
    stop_server
  fi
  echo "[$(date -Is)] Starting DOMINIUM server on 0.0.0.0:4175"
  DIST_DIR="$BASE/current/dist" HOST="0.0.0.0" PORT="4175" \
    node "$entry" >> "$BASE/logs/server.log" 2>&1 &
  server_pid="$!"
  server_fingerprint="$fingerprint"
  sleep 2
  if ! kill -0 "$server_pid" 2>/dev/null; then
    echo "[$(date -Is)] Server failed to start." >&2
    server_pid=""
    server_fingerprint=""
  fi
}
trap stop_server EXIT
trap 'exit 0' INT TERM
echo "[$(date -Is)] DOMINIUM watcher started; checking GitHub main every 60 seconds."
while true; do
  deploy="$BASE/current/bin/deploy-once.sh"
  [[ -s "$deploy" ]] || deploy="$BASE/bin/deploy-once.sh"
  bash "$deploy" >> "$BASE/logs/deploy.log" 2>&1 || true
  start_server
  sleep 60
done
