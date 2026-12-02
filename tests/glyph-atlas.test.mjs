import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { glyphAdvance, splitGlyphText } from "../src/engine/glyph.ts";

const readSource = (file) => readFile(new URL(file, import.meta.url), "utf8");

test("GPU atlas stores three fixed glyph masks for all density settings", async () => {
  const source = await readSource("../src/engine/glyph-batch.ts");
  assert.match(source, /ATLAS_COLUMNS\s*=\s*32/);
  assert.match(source, /ATLAS_ROWS\s*=\s*32/);
  assert.match(source, /ATLAS_CELL_WIDTH\s*=\s*MICRO_GLYPH_CELL\.width/);
  assert.match(source, /ATLAS_CELL_HEIGHT\s*=\s*MICRO_GLYPH_CELL\.height/);
  assert.match(source, /BASE_GLYPH_BANKS\s*=\s*3/);
  assert.match(source, /DENSITY_BANKS[\s\S]*"small"[\s\S]*"medium"[\s\S]*"large"/);
  assert.match(source, /scaleMode:\s*"nearest"/);
  assert.match(source, /GLYPH_ATLAS_CHARS\.entries\(\)/);
  assert.match(source, /rasterizeMicroGlyph/);
});

test("Unicode splitting preserves Polish letters and supplementary-plane symbols", () => {
  assert.deepEqual(splitGlyphText("ŁUCZ x32"), ["Ł", "U", "C", "Z", " ", "x", "3", "2"]);
  assert.deepEqual(splitGlyphText("👑A"), ["👑", "A"]);
});

test("glyph advance scales linearly with authored font size", () => {
  assert.equal(glyphAdvance(10), 6.800000000000001);
  assert.equal(glyphAdvance(20), 13.600000000000001);
  assert.equal(glyphAdvance(0), 1);
});

test("world glyphs are GPU-instanced quads, not one Pixi Text or Sprite per character", async () => {
  for (const file of ["../src/engine/glyph.ts", "../src/engine/world.ts", "../src/main.ts"]) {
    const source = await readSource(file);
    assert.doesNotMatch(source, /new\s+Text\s*\(/, file);
    assert.doesNotMatch(source, /new\s+Sprite\s*\(/, file);
    assert.doesNotMatch(source, /import\s*\{[^}]*\bText\b/s, file);
  }
  const batch = await readSource("../src/engine/glyph-batch.ts");
  assert.match(batch, /BufferUsage\.VERTEX/);
  assert.match(batch, /instance:\s*true/);
  assert.match(batch, /divisor:\s*1/);
  assert.match(batch, /instanceCount/);
  assert.match(batch, /DIRECT_GLYPH_FRAGMENT_SHADER/);
  assert.match(batch, /setAppearance\(terrainAmbient: number, glowIntensity: number, shimmerEnabled: boolean, timeSeconds: number\)/);
});

test("direct glyph shader writes the original atlas mask and authored tint to one output", async () => {
  const batch = await readSource("../src/engine/glyph-batch.ts");
  assert.match(batch, /const DIRECT_GLYPH_FRAGMENT_SHADER/);
  assert.match(batch, /texture\(uGlyphAtlas, vUV\)/);
  assert.match(batch, /coverage = clamp\(mask \* vTint\.a/);
  assert.match(batch, /finalColor = vec4\(clamp\(color, 0\.0, 1\.0\), coverage\)/);
  assert.match(batch, /uniform float uTerrainAmbient/);
  assert.match(batch, /uniform float uGlowIntensity/);
  assert.match(batch, /uniform float uShimmerEnabled/);
  assert.match(batch, /uTime \* 5\.2/);
  assert.match(batch, /material == 0u \? clamp\(uTerrainAmbient/);
  assert.doesNotMatch(batch, /layout\(location = [1-9]/);
  assert.doesNotMatch(batch, /outAlbedo|outNormalHeight|outEntityID/);
});

test("render graph attaches each world layer directly and has no flattened ASCII postprocess", async () => {
  const graph = await readSource("../src/engine/render-graph.ts");
  assert.match(graph, /createGlyphBatchRenderer\(\[/);
  for (const layer of ["terrain", "details", "structures", "effects"]) {
    assert.ok(graph.includes("layers." + layer), "missing direct layer " + layer);
  }
  const world = await readSource("../src/engine/world.ts");
  assert.match(world, /structures: entitiesLayer,[\s\S]*actors: entitiesLayer/);
  assert.match(world, /entitiesLayer\.sortableChildren = true/);
  assert.doesNotMatch(graph, /root: layers\.actors/);
  assert.match(graph, /glyphBatches\.setRoots\(roots\)/);
  assert.match(graph, /glyphBatches\.update\(\)/);
  assert.match(graph, /output: worldRoot/);
  assert.doesNotMatch(graph, /RenderTarget|GBuffer|CELL_FRAGMENT|Kawase|Bloom|uCellSize/);
});

test("zoom changes only world geometry; glyph identity and local dimensions are invariant", async () => {
  const batch = await readSource("../src/engine/glyph-batch.ts");
  const glyph = await readSource("../src/engine/glyph.ts");
  const main = await readSource("../src/main.ts");
  assert.match(batch, /const character = record\.character/);
  assert.match(batch, /clipGlyphRecord\(record\)/);
  assert.match(batch, /const glyphScaleX = transform\.scaleX/);
  assert.match(batch, /const glyphScaleY = transform\.scaleY \* \(atlas\.view\.flat\?1:2\)/);
  assert.match(batch, /const width = \(clipped\.right - clipped\.left\) \* Math\.abs\(glyphScaleX\)/);
  assert.match(batch, /const height = \(clipped\.bottom - clipped\.top\) \* Math\.abs\(glyphScaleY\)/);
  assert.match(glyph, /record\.size \* 0\.4/);
  assert.match(glyph, /record\.size \* 0\.575/);
  assert.doesNotMatch(batch, /record\.lod|strategicGlyph|minScreenCells|screenSpaceGlyphMinimum|profile\.unitScale|lodTier/);
  assert.doesNotMatch(glyph, /GlyphLod|strategicGlyph|minScreenCells|setLod/);
  assert.match(main, /worldRoot\.scale\.set\(zoom \* ISO_PROJECTION\.baseScale\)/);
  assert.match(main, /worldRoot\.rotation = ISO_PROJECTION\.rotation/);
  assert.match(main, /applyIsometricCameraTransform\(\)/);
  assert.match(main, /worldRoot\.position\.set\(px - offset\.x, py - offset\.y\)/);
  assert.doesNotMatch(main, /if \(zoom <= 0\.68\)/);
});

test("edge-pan only follows a pointer inside the map and clears it on leave", async () => {
  const main = await readSource("../src/main.ts");
  assert.match(main, /canvas\.addEventListener\("pointerleave", \(\) => \{\s*edgePointer = null;/);
  assert.match(main, /const insideMap = event\.pointerType!=="touch"&&event\.target===canvas/);
  assert.match(main, /!dialogOverlay\.hidden\) \{\s*edgePointer = null/);
  assert.match(main, /edgePointer = insideMap && event\.button === 0/);
});

test("terrain draws all simulation cells as individual glyphs without macro-cell replacement", async () => {
  const world = await readSource("../src/engine/world.ts");
  const grid = await readSource("../src/engine/grid.ts");
  assert.match(world, /for \(const tile of grid\.tiles\)/);
  assert.match(world, /terrainStyles: Record<TerrainKind/);
  assert.match(world, /brightnessLevels/);
  assert.match(world, /char: style\.glyph/);
  assert.doesNotMatch(world, /createTerrainOverview|overviewSymbols|minScreenCells|strategicGlyph|lod:/);
  assert.doesNotMatch(grid, /TerrainOverviewCell|createTerrainOverview/);
});

test("renderer compatibility hooks remain available to HUD and settings", async () => {
  const graph = await readSource("../src/engine/render-graph.ts");
  const main = await readSource("../src/main.ts");
  assert.match(graph, /setSettings\(settings: EffulgenceSettings\)/);
  assert.match(graph, /glyphBatches\.setAppearance\(settings\.terrainAmbient \/ 100, settings\.bloomIntensity \/ 100, settings\.shimmerEnabled, timeSeconds\)/);
  assert.match(graph, /getSettings\(\)/);
  assert.match(graph, /setLayers\(layers: WorldLayers \| null/);
  assert.match(graph, /stats:/);
  assert.match(main, /effulgence\.setLayers\(world\.layers, buildPreviewLayer\)/);
  assert.match(main, /effulgence\.setSettings\(effulgenceSettings\)/);
});
