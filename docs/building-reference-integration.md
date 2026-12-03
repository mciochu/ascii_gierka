# SHCDE building reference integration

Source: https://github.com/rustamNSU/shcde-map-editor/blob/main/editor/assets/templates/buildings.json (blob f78a110d48349066da2d0d8dde91de77b7b254a0).
Reference catalog: 69 samples. Active mappings: 47 IDs including aliases.
The catalog stores factual local cell coordinates, slots, flags, part dimensions and entrance offsets only; binary records are not included. Native flags are interpreted conservatively for DOMINIUM movement, not asserted to prove native behavior.

Active: main building dimensions, sparse reservation of auxiliary areas, independent passability, authoritative session recruitment on military grounds, client rendering of auxiliary footprint surfaces, snapshot layout IDs. Old saved entities without layout IDs keep rectangular reservations. Main center remains the building center.

Deferred: keep/campfire complex, stockpile root layout, multi-cell gates/drawbridges, new Bedouin/decorative entities, rotations, exact farm asset rendering, worksite entrance targeting, native health/cost/production verification, full UI preview and real browser/performance tests. Existing economy balancing remains unchanged. This is a staged integration, not completion of the full specification.

Balanced-map terrain is versioned to preserve old checkpoints; new matches provide additional oasis space. Legacy/imported terrain remains unmodified. Starting building anchors were adjusted for larger footprints. Server packaging includes the catalog; construction preview uses sparse boundary edges.
