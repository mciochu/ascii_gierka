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

test("the glyph atlas has 64 authored characters", () => {
  assert.equal(LUMINANCE_RAMP.length, 16);
  assert.equal(EDGE_GLYPHS.length, 8);
  assert.equal(SPECIAL_GLYPHS.length, 40);
  assert.equal(GLYPH_ATLAS_CHARS.length, 64);
  assert.equal(HALF_BLOCK_GLYPHS.length, 8);
  assert.equal(LUMINANCE_RAMP[0], " ");
  assert.equal(LUMINANCE_RAMP[15], "█");
});

test("glyph density selects a fixed authored mask size, never a camera zoom level", () => {
  assert.deepEqual(cellSizeForDensity("small"), [4, 6]);
  assert.deepEqual(cellSizeForDensity("medium"), [5, 7]);
  assert.deepEqual(cellSizeForDensity("large"), [6, 8]);
  assert.deepEqual(microGlyphActiveSize("small"), [3, 5]);
  assert.deepEqual(microGlyphActiveSize("medium"), [4, 6]);
  assert.deepEqual(microGlyphActiveSize("large"), [5, 7]);
});

test("visual settings normalize valid values and clamp out-of-range controls", () => {
  assert.deepEqual(normalizeEffulgenceSettings(null), DEFAULT_EFFULGENCE_SETTINGS);
  assert.deepEqual(normalizeEffulgenceSettings({
    density: "large", bloomIntensity: 999, terrainAmbient: 1, shimmerEnabled: false
  }), { density: "large", bloomIntensity: 150, terrainAmbient: 50, shimmerEnabled: false });
  assert.deepEqual(normalizeEffulgenceSettings({
    density: "broken", bloomIntensity: Number.NaN, terrainAmbient: Number.POSITIVE_INFINITY
  }), DEFAULT_EFFULGENCE_SETTINGS);
});

test("the monochrome atlas mask preserves its black right and bottom gutters", () => {
  assert.deepEqual(MICRO_GLYPH_CELL, {
    width: 6, height: 8, activeWidth: 4, activeHeight: 6, gutterRight: 1, gutterBottom: 1
  });
  const source = new Uint8Array(48 * 64);
  source[0] = 255;
  source[47 * 48 + 31] = 255;
  const mask = rasterizeMicroGlyph(source, 48, 64, 160, "medium");
  assert.equal(mask.length, 48);
  assert.ok([...mask].every((pixel) => pixel === 0 || pixel === 255));
  assert.equal(mask[0], 255);
  assert.equal(mask[5 * 6 + 3], 255);
  for (let y = 0; y < 8; y += 1) assert.equal(mask[y * 6 + 4], 0);
  for (let x = 0; x < 6; x += 1) assert.equal(mask[6 * 6 + x], 0);
});

test("a unit remains selectable at the same apparent screen radius across zoom levels", () => {
  for (const zoom of [0.15, 0.5, 1, 2]) {
    const worldRadius = unitPickRadiusWorld(zoom, 7);
    assert.ok(Math.abs(worldRadius * zoom - 14) < 1e-10);
  }
  assert.equal(unitPickRadiusWorld(1, 12), 18);
});