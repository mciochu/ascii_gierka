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

## Seventh increment — verified 2026-12-01
- Shared command path now supports physical 25-slot warehouse extensions, undo, capacity-aware refunds, atomic construction costs and four independent factions. Lobby remains two human players plus up to two AI; local games allow up to three AI. Imported map remains two factions at 200x200.
- Local and remote game projections use the same `src/rendering/session-world.ts` and `src/ui/session-inspector.ts`; the previous network-specific renderer and inspector files were removed. Projectile snapshots, shared reports, SVG catalog/action icons and corrected building camera shortcuts were added.
- Engineers construct catapults, trebuchets, rams and siege towers using actual resources and timed work; construction consumes the engineer as crew on completion. AI issues siege commands through the shared engine. Hostile-wall climbing has an initial ladder/assassin/siege-tower implementation; exhaustive siege combat and timed mining/tunneling behavior have not been verified.
- Corrected scenario cache keys to include participant count, bounded cache area, eliminated full-grid clone on checkpoint comparison, limited forest searches to nearby tiles and reused A* scratch arrays with generation stamps.
- Full `npm run verify` at c31d211 passed: 272 JavaScript/TypeScript tests passed, 3 optional source-map tests skipped, 0 failures; 5 Rust tests passed; typecheck, production build and WASM URL check passed.
- New WASM parity test verifies exact checkpoint hashes for local and server adapters with four factions, AI, commands and checkpoint restoration. It is not a full browser-to-server equivalence test.
- Actual two-client browser match at 6c299ed: all six checks passed (entry, recruitment, construction/resource isolation, movement, surrender, return to lobby); no browser errors.
- Seven-resolution browser catalog test at 7511e4a: 1920x1080, 1440x900, 1366x768, 1280x720, 768x1024, 390x844, 360x800 all loaded, exposed 56 entries each, no detected overflows/errors. This tests the catalog, not every inspector or all actions. Later changes are engine/test-only and passed the full automated suite.
- Headless VPS benchmark (150 fixed ticks, synthetic armies, Rust/WASM; no GPU or network): before/after A* optimization:
  - 200x200, 40 units: mean 2.48 -> 2.37 ms, p95 4.09 -> 3.49 ms, RSS 206 -> 195 MiB.
  - 400x400, 320 units: mean 8.84 -> 6.99 ms, p95 18.36 -> 9.22 ms, RSS 451 -> 340 MiB.
  - 800x800, 400 units: mean 21.45 -> 7.17 ms, p95 99.04 -> 10.30 ms, RSS 828 -> 662 MiB.
  - Full JSON snapshots average 12495 / 51618 / 59965 bytes respectively; not actual WebSocket delta throughput. RSS includes Node, benchmark fixture and grid cache, not production room-only memory.
- Remaining release gates: physically remove the unreachable legacy simulation/controller branches in main.ts after save migration and feature parity; migrate old v1-v4 saves without data loss; complete inspector/placement-preview parity, siege and AI behaviors; verify every unit/building/action, all panel types in every required resolution, actual browser FPS, long-running and reconnect/latency/load stress, security and public HTTPS/WSS, rollback and production smoke.
- No merge, service restart, production deployment, gateway change or deletion of old test folders. Tests performed in the isolated temporary checkout. Production remains on the existing branch. This increment is not full completion of the 20-section specification.

## Eighth increment — common startup and removal of the alternative simulation
- Removed the unreachable browser simulation, its direct gameplay handlers and the unused legacy bot economy/lord modules. The renderer initializes terrain and projects authoritative session snapshots; it no longer constructs a separate starting army or runs an independent simulation.
- Local and network adapters implement GameRuntime; launchGameRuntime is the sole browser initialization path. Both use common scenario and AI participant configuration. The new-game menu selects local or remote mode; direct room discovery remains a network-only transport convenience.
- The common placement resolver supplies production placement previews. The HUD uses snapshot state and the shared inspector; campfire and civilian minimap markers are derived from that state.
- Extended parity tests cover three maps and identical checkpoints after economy, construction, religion, fear, trade, warehouse expansion/undo, worksite control, recruitment, movement, demolition and ticks. Architecture regression tests reject reintroduction of alternative world initialization or browser simulation.
- Verification: 278 JS/TS tests passed, zero failed, three optional original source-map tests skipped, one explicit TODO for legacy save migration; five Rust tests passed. Typecheck, production build and WASM URL check passed. The preceding cleanup commit passed the six-check real WebSocket browser match.
- Current checkpoint saves work; original v1-v4 saves remain preserved but are not yet migrated. The architecture cleanup is not a claim that every gameplay mechanic or release gate in the broader specification is complete.
- Production main, running service and public gateway are unchanged. Remaining release gates include old-save migration, comprehensive feature/visual/performance and long-running network validation.

## Ninth increment — legacy saves retired by owner decision
- The project owner explicitly waived migration of pre-unification v1–v4 singleplayer saves. The historical save keys (original map, first imported map and terrain revision 2) are removed on startup of the new browser menu. No new session checkpoint, visual setting or unrelated storage key is deleted.
- Removed unused legacy squad migration code and its obsolete compatibility tests, replaced the migration TODO with a regression test for exact-key cleanup and preservation of current saves. Current GameSession checkpoint format and save/load behavior are unchanged.
- Legacy save migration is no longer a release gate. Other feature, visual, performance and network release gates remain. Production is unchanged until deployment.
