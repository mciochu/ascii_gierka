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

Next compatibility stages (not implemented by this reader):
- Source coordinate topology and full-resolution terrain, movement masks,
  height, resource and vegetation layers, without downsampling.
- Stable source identifiers mapped to actual building/unit/player records.
- Multiple factions and AI, per-player economy, spawn points, restrictions,
  starting goods and scenario conditions/events.
- Map selector/import worker, map-specific saves, renderer chunking,
  navigation benchmarks and comparison with original game.
- Other format variants only after testing actual fixtures.

References: Sourcehold map section documentation (format research, not
bundled GPL library), Mark Adler's zlib-licensed blast decoder (altered JS
implementation; notice in src/maps/BLAST-LICENSE.txt).
