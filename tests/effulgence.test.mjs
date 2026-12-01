import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_EFFULGENCE_SETTINGS,
  EDGE_GLYPHS,
  GLYPH_ATLAS_CHARS,
  LUMINANCE_RAMP,
  SPECIAL_GLYPHS,
  HALF_BLOCK_GLYPHS,
  MICRO_GLYPH_CELL,
  cellSizeForDensity,
  microGlyphActiveSize,
  unitPickRadiusWorld,
  rasterizeMicroGlyph,
  normalizeEffulgenceSettings
} from "../src/engine/effulgence.ts";

test("the glyph atlas keeps its shading ramps and preloads keyboard characters", () => {
  assert.equal(LUMINANCE_RAMP.length, 16);
  assert.equal(EDGE_GLYPHS.length, 8);
  assert.ok(SPECIAL_GLYPHS.length >= 48);
  assert.ok(GLYPH_ATLAS_CHARS.length > 100);
  for (const character of ["A", "z", "9", "%", "♞", "⚔", "╋", "»", "♚", "›", "◆", "⚒", "✠"]) {
    assert.ok(GLYPH_ATLAS_CHARS.includes(character), "missing glyph " + character);
  }
  assert.equal(HALF_BLOCK_GLYPHS.length, 8);
  assert.equal(LUMINANCE_RAMP[0], " ");
  assert.equal(LUMINANCE_RAMP[15], "█");
});

test("glyph density selects a fixed authored mask size, never a camera zoom level", () => {
  assert.deepEqual(cellSizeForDensity("small"), [6, 10]);
  assert.deepEqual(cellSizeForDensity("medium"), [8, 12]);
  assert.deepEqual(cellSizeForDensity("large"), [10, 14]);
  assert.deepEqual(microGlyphActiveSize("small"), [10, 16]);
  assert.deepEqual(microGlyphActiveSize("medium"), [14, 22]);
  assert.deepEqual(microGlyphActiveSize("large"), [18, 26]);
});

test("visual settings normalize valid values and clamp out-of-range controls", () => {
  assert.deepEqual(normalizeEffulgenceSettings(null), DEFAULT_EFFULGENCE_SETTINGS);
  assert.deepEqual(normalizeEffulgenceSettings({
    density: "large", bloomIntensity: 999, terrainAmbient: 1, shimmerEnabled: false
  }), { density: "large", bloomIntensity: 150, terrainAmbient: 50, terrainTexture: 100, shimmerEnabled: false });
  assert.deepEqual(normalizeEffulgenceSettings({
    density: "broken", bloomIntensity: Number.NaN, terrainAmbient: Number.POSITIVE_INFINITY
  }), DEFAULT_EFFULGENCE_SETTINGS);
});

test("the monochrome atlas mask preserves its black right and bottom gutters", () => {
  assert.deepEqual(MICRO_GLYPH_CELL, {
    width: 20, height: 28, activeWidth: 18, activeHeight: 26, gutterRight: 1, gutterBottom: 1
  });
  const source = new Uint8Array(160 * 224);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) source[y * 160 + x] = 255;
    for (let x = 24; x < 32; x += 1) source[y * 160 + x] = 255;
  }
  for (let y = 40; y < 48; y += 1) {
    for (let x = 24; x < 32; x += 1) source[y * 160 + x] = 255;
  }
  const mask = rasterizeMicroGlyph(source, 160, 224, 160, "medium");
  assert.equal(mask.length, 560);
  assert.ok([...mask].every((pixel) => pixel >= 0 && pixel <= 255));
  assert.equal(mask[0], 255);
  assert.equal(mask[5 * 20 + 3], 255);
  for (let y = 0; y < 28; y += 1) {
    for (let x = 14; x < 20; x += 1) assert.equal(mask[y * 20 + x], 0);
  }
  for (let x = 0; x < 20; x += 1) assert.equal(mask[22 * 20 + x], 0);
});

test("a unit remains selectable at the same apparent screen radius across zoom levels", () => {
  for (const zoom of [0.15, 0.5, 1, 2]) {
    const worldRadius = unitPickRadiusWorld(zoom, 7);
    assert.ok(Math.abs(worldRadius * zoom - 14) < 1e-10);
  }
  assert.equal(unitPickRadiusWorld(1, 12), 18);
});
