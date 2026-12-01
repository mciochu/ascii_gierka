# Building functionality audit — first implementation tranche

Base: bc982d1. The shared GameSession is authoritative for local and network play.
All 56 catalog items have real lifecycle regression coverage in tests/building-lifecycle.test.mjs (57 passing tests including wall-line). Fixtures seed resources for independent lifecycle checks; this does not demonstrate a complete player economy.

Implemented: shared placement validation and aliases, contiguous wall-line command, costs/ownership/footprints, cargo recovery, physical gathering and ox collection, combined storage capacity, inn beer delivery and consumption, staffed medical/fire services, garrison-dependent tower firing, hidden wolf pits, special-action failure propagation, fire footprint damage, expanded economic AI priorities and inspector state.

Verification: npm run verify: 336 JavaScript/TypeScript tests passed, 3 skipped, 0 failed; 5 Rust tests passed; typecheck, production build and WASM URL check passed.

Remaining acceptance gates: dedicated long-running end-to-end production and service tests, all building-specific special actions, miner tunnelling and wall-crown traversal, all-building inspector visual checks at all requested resolutions, load benchmarks for building counts, comprehensive AI and multiplayer building-action parity, final browser verification and production deployment. Catalog lifecycle coverage is not equivalent to completion of these gates.

No production deployment in this tranche.
