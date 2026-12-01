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
