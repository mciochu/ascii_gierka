# Building functionality audit — first implementation tranche

Base: bc982d1. The shared GameSession is authoritative for local and network play.
All 56 catalog items have real lifecycle regression coverage in tests/building-lifecycle.test.mjs (57 passing tests including wall-line). Fixtures seed resources for independent lifecycle checks; this does not demonstrate a complete player economy.

Implemented: shared placement validation and aliases, contiguous wall-line command, costs/ownership/footprints, cargo recovery, physical gathering and ox collection, combined storage capacity, inn beer delivery and consumption, staffed medical/fire services, garrison-dependent tower firing, hidden wolf pits, special-action failure propagation, fire footprint damage, expanded economic AI priorities and inspector state.

Verification: npm run verify: 336 JavaScript/TypeScript tests passed, 3 skipped, 0 failed; 5 Rust tests passed; typecheck, production build and WASM URL check passed.

Remaining acceptance gates: dedicated long-running end-to-end production and service tests, all building-specific special actions, miner tunnelling and wall-crown traversal, all-building inspector visual checks at all requested resolutions, load benchmarks for building counts, comprehensive AI and multiplayer building-action parity, final browser verification and production deployment. Catalog lifecycle coverage is not equivalent to completion of these gates.

No production deployment in this tranche.

## Second implementation tranche — fortress movement and production flow

Base: cf24abd. Added continuous movement along connected wall crowns, cell reservations, cancellation when a wall disappears, and timed mining at reachable perimeter cells (12 seconds of work, 450 damage; tunable balance). Both use the shared world tick. Mining progress and the number of crown cells remaining are shown in the owner inspector only; checkpoints preserve both mechanics. The current model does not yet implement a separate underground tunnel network or tower-to-wall crown connections.

Civilian deliveries now route to the actual accessible building perimeter, preserve cargo when a workshop is paused, and do not deliver ox cargo or finish a service return trip on the same tick as collection/intervention.

Added 4 fortress mechanics tests and 24 production-flow tests covering two actual deliveries for each of the 20 recipe variants, physical beer delivery, medical/fire services, and pausing with cargo. Fixtures isolate the mechanics; this is not a full long-duration campaign. One mining test compares full local and server checkpoints before and after restoring an in-progress job.

Full npm run verify: 364 JS/TS passed, 3 skipped, 0 failed; 5 Rust passed; typecheck, Vite build and WASM URL check passed.

Remaining: detailed special defense tests, full visual inspector audit across seven sizes, production-scale benchmarks, extended AI and real browser multiplayer checks, and final release. No production deployment.

## Third implementation tranche — connected fortress defense and civilian routing
Base: a6772bd. Crown traversal now supports towers connected to walls along shared footprint edges, reserves capacity, follows the edge portal rather than passing outside the footprint, and cancels when a connection disappears. Defense regressions exercise the wolf pit, incendiary tar pit, oil cauldron, kennel, staffed towers and siege command restrictions. Workers retain their assigned job when a route is temporarily blocked, retry with deterministic delays, and use one multi-goal path search for building entrances. Rust state reconciliation indexes existing records by ID.

Verification: npm run verify passed (373 JS/TS passed, 3 skipped, 0 failures; 5 Rust tests passed; typecheck/build/WASM URL passed). The intermediate browser match passed six checks with no console errors, but timed out during the final return to menu; this is not a successful full browser run.

Headless synthetic 400x400, four factions, 200 ticks (first 20 warm-up), same fixture and WASM before/after; mean tick milliseconds and p95:
| Buildings | Workers | Before mean / p95 | After mean / p95 |
|---:|---:|---:|---:|
| 50 | 80 | 5.80 / 8.05 | 6.04 / 8.43 |
| 100 | 80 | 65.32 / 77.47 | 10.77 / 27.31 |
| 250 | 174 | 18.19 / 25.21 | 24.53 / 60.49 |
| 500 | 348 | 28.11 / 34.90 | 35.41 / 69.21 |

500 exceeds the normal 280-building total limit. This test is not browser FPS or a guarantee of production capacity. Improved blocked-route scenario at 100 buildings; large scenarios regress compared with the previous baseline and still require optimization. Reproducible script: scripts/building-benchmark.mjs. Remaining gates: full long-duration economy and AI campaigns, visual inspector matrix at seven sizes, final real browser match and larger-load optimization. No production deployment.

## Fourth implementation tranche — economy performance and extended campaigns
Base: fc83e8a. Derived population/inventory counters now use the authoritative state directly rather than passing all workers, stocks and routes through the WASM JSON ABI. Rust still performs population simulation, monthly settlements and existing mutations. Counter equivalence with Rust is explicitly tested. Indexed worksites and stores and cached per-tick fear multipliers avoid repeated searches. AI retains worker reserves, limits construction attempts, reserves gold and delays expensive military expansion until the economy is stronger.

Headless synthetic benchmark (same fixture, map 400x400, four factions, 200 ticks, last 180 measured; prior recorded run vs this run):
| Buildings | Workers | Prior mean / p95 (ms) | New mean / p95 (ms) |
|---:|---:|---:|---:|
| 50 | 80 | 6.04 / 8.43 | 3.02 / 4.21 |
| 100 | 80 | 10.77 / 27.31 | 5.84 / 23.97 |
| 250 | 174 | 24.53 / 60.49 | 14.08 / 52.84 |
| 500 | 348 | 35.41 / 69.21 | 17.30 / 48.08 |

The 500-building fixture exceeds the normal 280-building total limit. Means improved relative to the preceding tranche and the original baseline, but p95 at 250/500 remains worse than the original pre-defense baseline. Not browser FPS or a guarantee of production capacity.

New Rust/WASM economy regression: 360 simulated seconds, thirteen worksites, no initial intermediate goods, physical production chains, workshop pause/resume, exact material accounting across inventories, cargo, pending outputs, input buffers, and monthly food/beer sinks. The fixture starts with initial food and wood, with isolated worksites rather than a full built settlement. All checks passed.

Actual four-AI GameSession campaign on 200x200: 360 simulated seconds, repeated JSON checkpoint/reload every 60 s, resource, storage and worker reference invariants passed. Before AI changes the match ended at 257.5 s, the surviving AI had 10 gold and 6 residents. After changes, three factions remained active at 360 s, each with 14 buildings, 10–11 residents, 3 idle residents, 356–480 gold and food reserves; two built hops/brewery/inn, one built iron mine/blacksmith/armourer. One campaign is not proof of optimal AI balance. Reproduce with node scripts/ai-campaign.mjs 360.

Full npm run verify: 375 JS/TS passed, 3 optional skips, 0 failures, 5 Rust tests passed, TypeScript/Vite/WASM verification passed. Remaining: full visual inspector audit across seven sizes, final real browser multiplayer check (previous run 6/7), broader campaigns and reducing worst-case route spikes. No production deployment.

## Fifth implementation tranche — building inspectors and browser verification
Base: 1a7269c. The shared inspector separates action pages (five actions per page) from detail pages (four readable fields per page). Displays numeric HP, footprint, production progress and product, worker counts/status, input/output buffers, warehouse inventory and capacity, housing, garrison capacity, gate state and special stocks. Disabled recruitment and expansion controls include visible reasons, not merely hover text. HP updates in place. Market controls retain a compact layout. Mobile detail pages receive extra height only when needed. Lobby leave requests now have a bounded timeout; leaving an expired room returns to the menu without an unhandled rejection.

Reproducible Chromium component matrix: scripts/test-building-inspectors-browser.mjs (run with PLAYWRIGHT_MODULE and necessary Chromium libraries). Uses the actual inspector renderer, game HTML and CSS through an isolated Vite server, with synthetic healthy/damaged and resource-poor snapshots. Tests all 56 catalog entries (crenellations represented by upgraded wall) plus keep, dug moat and three storage modules, at 1920x1080, 1440x900, 1366x768, 1280x720, 768x1024, 390x844, 360x800. Each resolution: 61 cases, 159 action/detail pages, 192 command callbacks (including market thresholds), 21 disabled controls with reasons, no overflow or console errors. Total: 427 cases, 1113 pages, 1344 callbacks, 147 disabled controls; 194 screenshots generated. Representative screenshots visually reviewed. The matrix tests actual UI rendering and command emission, not server execution of every command, and does not render the game map or measure zoom.

Real browser match passed 7/7, including local recruitment/save/load, two actual WebSocket clients (desktop and mobile), recruitment, construction, movement, surrender and return to menu, no console errors. Run used the intermediate UI build with the leave fix; final cosmetic/HP changes separately passed the component matrix and full npm run verify (375 JS/TS passed, 3 optional skips, 0 failed; 5 Rust passed; TypeScript/build/WASM URL passed).

Remaining release gates: broader end-to-end multiplayer building action and reconnect coverage, real-map zoom and footprint visual coverage, further worst-case large-settlement routing optimization and final release audit. No merge or production deployment in this tranche.

## Building icon refinement
Base: b6f4a17. Replaced category-based fallback symbols for known buildings with 61 original, function-specific SVG paths. All 56 catalog entries have distinct paths; canonical aliases consistently match the inspector, and the keep, dug moat and three storage modules also have explicit icons. Enlarged catalog pictograms to 40 px desktop and 34 px mobile (25 px for very short landscape), selected-building header to 27 px. World glyphs and game mechanics remain unchanged.

Two dedicated registry tests pass. Chromium rendered all 61 icons, checked geometry and nonempty/distinct rasterization at 24, 34 and 40 px (183 unique raster checks, no errors). Gallery visually reviewed and similar silhouettes refined. Full verify and inspector matrix were run with the new registry and dimensions; final path-only refinements additionally passed both dedicated tests and the gallery check. No deployment.
