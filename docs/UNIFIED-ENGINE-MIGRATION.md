# DOMINIUM unified engine migration

Baseline: bbfed7c217c2f5207470ebd5d7db7fe63557caf7. Development branch only; do not deploy before full verification.

## Baseline findings
- main.ts (204165 bytes) still owns a separate local simulation, save format and UI mutations.
- game-session.mjs (21675 bytes) uses a two-side match model and a fixed 200x200 map. Shared battle/economy helpers do not make these the same session.
- The existing unified-game-core test checks source text and individual shared helpers, not local/server replay parity.
- network-inspector.ts and replicated-world.ts remain separate projections.
- Match rules depended on the multiplayer directory; the registry was partly derived from UI catalog.
- HTTP requests drove the server clock. Unfiltered snapshots exposed assassins.

## First increment
- Move the existing combined definitions into engine/game-definitions.ts with compatibility re-export. This is not yet a single canonical catalog: the local build controller and UI dependency remain.
- Add an independent server tick scheduler; retain request-time advancement for compatibility, using the same clock. Disconnect pause policy remains unchanged.
- Filter assassin visibility using the battle spatial index and reject attacks on concealed targets. Remove hidden target IDs from snapshots. This is not a full information-security audit.
- Reject invalid participant IDs before surrender or snapshot.
- Add regression tests for these cases; execution is required before merge.

## Remaining migration gates
1. Full behavior inventory and baseline verification; no deletion of functioning systems.
2. Extract authoritative session, commands, faction ownership and complete canonical definitions; remove UI dependency.
3. Move local economy, building, recruitment, movement, warfare, AI and saves into that session without losing behavior.
4. Switch both local and remote runtime to the same API. Compare deterministic command replays and state hashes.
5. WebSocket transport, sequencing, reconnection, deltas and secure filtered views.
6. Shared HUD and renderer; map balance, AI and siege mechanics; performance and save migration.
7. Full regression, multiplayer, browser, seven-resolution visual and performance verification before merge and one deployment.

Do not treat this increment as full singleplayer/multiplayer unification. No production deployment.

## Second increment (unverified)
- Move catalog metadata into engine/build-catalog.ts. Compatibility exports preserve existing UI imports. Recruitment definitions no longer silently exclude recipes without glyph overrides.
- Introduce createGameSession as shared constructor and local-session.mjs as a headless local adapter; the legacy browser controller is not switched yet because doing so would lose maps, saves, AI and UI features.
- Implement session tax, ration, worksite, automatic market and release-garrison commands. Per-player private economy view exposes settings, storages and worksites. Physical storage expansion remains unported.
- Serialize pending browser commands rather than discarding them while an HTTP command is in flight. Still HTTP, not WebSocket or reconnect-safe sequencing.
- Add adapter replay and economy isolation tests. This is not a full browser equivalence test or complete migration.

## Third increment (pending verification)
- Shared deterministic scenario generator with mirrored accessible resources around both starting estates and dimensions 200/400/800. Browser replicated renderer uses the same scenario grid as the server. Original frontier remains available through the engine API; imported-map migration and lobby selection are still pending.
- Introduce deterministic AI controller as ordinary participant in createGameSession; it submits normal economic, recruitment, construction, attack and repair commands, with no free resources. This is a basic AI, not complete siege or strategy parity.
- Recover cargo from destroyed worksites and storage using actual replacement storage; no imaginary stock when storage is unavailable. Regression tests cover this recovery.

## Fourth increment (pending verification)
- Both new browser demo games now launch createLocalSession with the same createGameSession constructor as the server, using the existing snapshot-driven renderer and command UI. AI participates via ordinary commands. The old browser simulation code is retained for migration review and is no longer the normal menu path. This is the first actual local browser integration, not yet feature-complete.
- Added imported map scenario, local clock, speed and pause, versioned private checkpoints including grid changes, units, faction economy, AI progression, projectiles and fire. New saves use a separate key to preserve all old v1-v4 saves; old save migration remains incomplete.
- Added checkpoint replay and imported map tests. Shared HUD parity, storage modules/undo, detailed reports, siege, WebSocket, browser tests and legacy code removal remain gates to deployment.

## Fifth increment (pending verification)
- Actual remote game transport uses authenticated WebSocket with independent server clock, ordered/idempotent commands, acknowledgements, state deltas, periodic full snapshots and reconnect replay. Lobby remains HTTP, as do compatibility endpoints for existing automation; neither has separate simulation rules.
- Browser receives state push rather than polling HTTP. Ping/pong records latency. Gateway patch candidate supports a scoped upgrade proxy; WSS follows HTTPS origin, but TLS/public gateway deployment is not performed yet.
- Tests exercise actual WebSocket server with two independent connections, reconnect/dedup and snapshot delta round trip. Full browser and network loss stress still require verification.

## Sixth increment and verification checkpoint
- Shared inspector exposes worksite controls, warehouse-specific inventory, market thresholds and action paging. Both runtimes expose tax/ration and rendering settings. Recruitment checks idle workers and rolls back a failed spawn.
- Full npm run verify passed at d70811d: 266 JavaScript/TypeScript tests passed, 3 optional original-map tests skipped, 0 failed; 5 Rust tests passed; typecheck, production build and WASM URL check passed.
- Browser tests at 6741cef passed all six checks through actual WebSocket using two clients: enter match, recruitment, construction/resource isolation, movement, surrender, return to lobby; zero browser errors. Earlier HTTP-adapter browser test at 83a0674 also passed.
- Tests ran in an isolated temporary VPS checkout. Production main, running service and public gateway were not changed.
- Do not merge yet: old singleplayer branches still exist in main.ts; physical storage modules/undo, old-save migration, complete inspector/report parity, expanded siege and AI, more than two factions, full scenario lobby selection, complete visual-resolution matrix and measured performance/security/TLS deployment gates are outstanding. A shared session is now used by both normal game launch paths, but this is not complete feature parity.
