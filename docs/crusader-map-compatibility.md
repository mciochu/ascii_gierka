# Crusader map compatibility — stage 1: binary input

The reader is independent of the current DOMINIUM world. It accepts classic
100/150-slot directories, retains the complete original bytes and exposes
every section, including unknown identifiers. Compressed sections are
decoded using PKWARE DCL and verified with CRC32. Unknown data is preserved,
not interpreted or silently replaced. Input and expanded-size limits protect
against corrupt files and decompression bombs.

```sh
node scripts/inspect-crusader-map.mjs "/path/to/map.map"
DOMINIUM_MAP_FIXTURE="/path/to/map.map" node --test tests/crusader-map.test.mjs
```

Actual uploaded reference tested independently: A piece of Heaven.map,
SHA-256 0d44b9e75d4bda0435f98ea2e420d0ac1522290c9ad43d8fe16b7aba1bc5f4b6,
1,286,901 input bytes, size field 400, 122 sections, 25,168,385 expanded bytes.
All sections were readable; all compressed section CRCs matched.

Stage 2 foundation: `crusader-topology.mjs` preserves all 80,400 serialized
source coordinates and exposes ten native layers without resampling. All
804,000 individual layer values matched the uploaded original in a local test;
the index/coordinate mapping round-tripped all 80,400 tiles. This does not
establish full semantic interpretation or playable compatibility.

Next compatibility stages (not implemented by these readers):
- Connect native terrain, movement masks, height, resource and vegetation
  layers to the actual DOMINIUM world, renderer and pathfinding without downsampling.
- Stable source identifiers mapped to actual building/unit/player records.
- Multiple factions and AI, per-player economy, spawn points, restrictions,
  starting goods and scenario conditions/events.
- Map selector/import worker, map-specific saves, renderer chunking,
  navigation benchmarks and comparison with original game.
- Other format variants only after testing actual fixtures.

References: Sourcehold map section documentation (format research, not
bundled GPL library), Mark Adler's zlib-licensed blast decoder (altered JS
implementation; notice in src/maps/BLAST-LICENSE.txt).

## Decoder audit (2026-12-01)

Corrected DCL handling of a single zero flush byte after an exactly
byte-aligned end marker. The old strict check rejected 49 of 216 independent
node-pkware 6.0.0 compression combinations; all 216 now round-trip exactly.
Header parsing now follows the length-prefixed structure, verifies both
preview and description CRCs, enforces directory layout/version consistency,
and isolates the original bytes from caller modifications.

Independent corpus: sourcehold/sourcehold-maps commit
4f54a802b622180aab99e2767d8f27b723429def, six files in
resources/map/crusader/*.map and resources/xlcr.map. These represent two
distinct terrain layouts (200 and 400), four description variants of the
200 map including its original, and a duplicate 400 file. All use version
172 and 150-slot directories. Compared to node-pkware 6.0.0:
732/732 sections byte-identical (82,658,790 expanded bytes), including
294 compressed sections; 12/12 compressed header blocks identical.
All 4,824,000 values in ten tile layers matched their raw little-endian
representation. All 80,400 coordinate indices independently matched the
Sourcehold row formula. Local validation of the user reference map verified
122/122 sections (49 compressed), both header CRCs and 804,000 native values;
the original SHA-256 and exact input bytes were preserved. Mutated preview
and description CRCs were rejected. The independent decompressor comparison
was performed on the public corpus, not the user reference file.

Reproduce with a separately installed node-pkware 6.0.0 (not a production
dependency):
```sh
node scripts/audit-crusader-decoder.mjs /path/to/node-pkware/dist/simple/index.js /path/to/*.map
node --test tests/crusader-map.test.mjs tests/crusader-topology.test.mjs
```

Limitations: 100-slot directories and 160/300 nominal sizes are covered
by synthetic fixtures only. No real Stronghold (2001), Extreme, or Definitive
Edition compatibility claim. Uncompressed sections have no stored CRC and
cannot be authenticated by format validation. Native layer comparisons
verify byte/value fidelity, not complete interpretation or playable
scenario compatibility. The importer is not yet attached to the game UI.
