# Map 01 terrain refinement
The new terrain bytes were regenerated from the original A piece of Heaven.map
(SHA-256 0d44b9e75d4bda0435f98ea2e420d0ac1522290c9ad43d8fe16b7aba1bc5f4b6).
Flag interpretation follows Sourcehold's research in
sourcehold/tool/memory/map/terrain/logics.py and Section-1037 documentation.
Logic flags (1003) distinguish boulders/stone deposits, rocky obstacles, iron,
trees, rivers, fords, marshes and moats; texture flags (1037) distinguish
ordinary rocky earth, scrub, grass, beach and driven sand. Logical height
(1045), graphic family (1002) and direction flags (1006) inform the approximate
hill/cliff classification. Not all native direction flags are fully decoded.

The adapter retains the demo's 200x200 orientation and uses two original
interior cells per target cell, prioritizing terrain features. This is NOT a
lossless playable native map, nor a claim of exact original pathfinding.
The original file remains separate from the demo. To regenerate:
node scripts/convert-demo-terrain.mjs "A piece of Heaven.map" > src/maps/map-01-data.ts

Map 01 terrain revision 2 has a new save key, dominium.save.map1.terrain2.v1.
The original map-01 slot is preserved but not loaded into the changed terrain,
as old buildings can overlap new obstacles. Map 00's save slot is unchanged.
