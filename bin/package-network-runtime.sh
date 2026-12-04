#!/usr/bin/env bash
# Package the server-side modules shared with the browser. Called after verify.
set -Eeuo pipefail
source_root="$1"
release_root="$2"
mkdir -p "$release_root/src/networking" "$release_root/node_modules" "$release_root/src/engine" "$release_root/src/multiplayer" "$release_root/src/ui" "$release_root/src/maps" "$release_root/bin"
cp "$source_root/src/engine/"{grid,placement,building-reference,building-geometry,building-models,building-platforms,special-buildings,warfare,economy-rules,town-rules,fortifications,movement,unit-ai,simulation,logistics,storage-layout,civilian-world,rust-engine,battle,fire-system,projectiles,orders,construction,construction-rules,action-costs,fortress-work,special-actions,game-core,game-definitions,build-catalog,siege,resource-nodes}.ts "$release_root/src/engine/"
cp "$source_root/src/engine/game-session.mjs" "$release_root/src/engine/"
cp -a "$source_root/src/engine/ai" "$release_root/src/engine/"
cp "$source_root/src/multiplayer/rules.ts" "$release_root/src/multiplayer/"
cp "$source_root/src/ui/catalog.ts" "$release_root/src/ui/"
cp "$source_root/src/maps/"{active-map,map-01-layout,map-01,map-01-data,session-scenarios}.ts "$release_root/src/maps/"
cp "$source_root/src/networking/snapshot-delta.ts" "$release_root/src/networking/"
cp -a "$source_root/node_modules/ws" "$release_root/node_modules/ws"
# Existing watcher hashes bin/*.mjs. A shared rules change must also restart the backend.
fingerprint="$(cd "$release_root"; sha256sum src/engine/*.ts src/engine/*.mjs src/engine/ai/*.mjs src/multiplayer/*.ts src/ui/*.ts src/maps/*.ts src/networking/*.ts | sha256sum | awk '{print $1}')"
printf 'export const runtimeFingerprint = "%s";\n' "$fingerprint" > "$release_root/bin/runtime-fingerprint.mjs"
printf '{"type":"module","private":true}\n' > "$release_root/package.json"

# Fail before the release is activated if any transitive server import is missing.
(cd "$release_root" && node --input-type=module -e 'await import("./src/engine/game-session.mjs")')
