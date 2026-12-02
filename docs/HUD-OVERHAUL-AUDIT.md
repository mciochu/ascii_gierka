# HUD overhaul — 2026-12-02

Implemented on feature/complete-buildings, using the existing shared GameSession.
- Shared action-costs module for construction, recruitment, repair, siege equipment and storage expansion, with exact shortage quantities.
- Catalog displays prices and shortages without hovering; dedicated placement panel shows stock, requirements, footprint, placement result and cancel. Wall-line preview estimates affordable prefix and server acknowledgement reports actual count.
- Original SVG building icons retained; new resource, unit and action paths. No raster atlas required at runtime.
- Inspector shows recruitment/repair/expansion/siege costs, market quotes, batch recruitment (up to five per UI order, charged only for successful recruits), and disabled-action reasons.
- Iron, pitch and idle workers in header; resource report access, own-building warnings, clickable camera focus and optional map status markers.
- Responsive layout, including landscape inspector and market panel.

## Verified
- npm run verify: 382 JS/TS passed, 3 skipped optional tests, zero failures; 5 Rust tests passed; typecheck, production build and WASM URL check passed.
- SVG browser geometry/raster checks: 127 icons at five sizes (635 checks); no empty or duplicate rasterizations or reported errors. This does not establish subjective visual quality.
- Final component inspector matrix: all ten requested sizes, 61 building types and 159 pages per size, 191 action callbacks and 86 disabled controls per size; no overflow or browser errors. Synthetic component snapshots, not 1910 actual network commands.
- Catalog browser checks validate all 56 entries and representative placement/cancel per page. Final rerun in progress at time of report; seven sizes completed without failures. Earlier run revealed portrait placement overflow, fixed by dedicated placement layout.
- Current real match browser run reached local recruitment and checkpoint save/load assertions, then timed out on screenshot before recording the completed check. Multiplayer portion not reached. Prior branch browser match results cannot certify this revision.

## Remaining acceptance gates
- Complete final catalog rerun; real multiplayer including reconnect, all new commands and full end-to-end screenshot verification.
- Complete action-specific preflight including special buildings, threat-dependent repairs and storage limits; richer placement constraints and overlays, selected-object production information, remaining static UI icons and minimap/individual faction markers.
- Full zoom and browser FPS/frame-time benchmark, accessibility and pointer/touch testing across all resolutions.
- Review all 33 requirements before merge and production release. No production deployment performed.
