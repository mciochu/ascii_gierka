import test from "node:test";
import assert from "node:assert/strict";
import { Container } from "pixi.js";
import { addGlyph } from "../src/engine/glyph.ts";
import { watchGlyphLayer } from "../src/engine/glyph-invalidation.ts";
import { buildMinimapTerrain } from "../src/engine/minimap.ts";
import { createWorldGrid } from "../src/engine/grid.ts";
import { nearestCombatTarget } from "../src/engine/combat-targeting.ts";

function countGlyphs(node) {
  let count = node.glyphRecords?.length ?? 0;
  for (const child of node.children) if (child instanceof Container) count += countGlyphs(child);
  return count;
}

test("dirty-layer invalidation keeps a 40k-glyph terrain batch untouched when actors move", () => {
  const terrain = new Container();
  for (let index = 0; index < 40_000; index += 1) {
    addGlyph(terrain, { char: ".", x: index % 200, y: Math.floor(index / 200), size: 10, color: "#777777" });
  }
  let terrainDirty = true;
  watchGlyphLayer(terrain, () => { terrainDirty = true; });
  assert.equal(countGlyphs(terrain), 40_000);
  terrainDirty = false;

  const actors = new Container();
  const soldier = new Container();
  actors.addChild(soldier);
  const marker = addGlyph(soldier, { char: "†", x: 10, y: 20, size: 18, color: "#ddddcc" });
  let actorsDirty = true;
  watchGlyphLayer(actors, () => { actorsDirty = true; });
  actorsDirty = false;

  for (let frame = 0; frame < 60; frame += 1) {
    soldier.position.set(frame + 1, (frame + 1) * 0.5);
    assert.equal(actorsDirty, true);
    actorsDirty = false;
    assert.equal(terrainDirty, false, "movement in the actor layer cannot dirty the static terrain layer");
  }
  marker.text = "⚔";
  assert.equal(actorsDirty, true, "glyph text changes invalidate the actor layer");
  actorsDirty = false;
  marker.style.fill = "#ff0000";
  assert.equal(actorsDirty, true, "glyph color changes invalidate the actor layer");

  terrain.destroy({ children: true });
  actors.destroy({ children: true });
});

test("dynamic children added after initialization are watched for transforms", () => {
  const root = new Container();
  let dirty = false;
  watchGlyphLayer(root, () => { dirty = true; });
  const soldier = new Container();
  root.addChild(soldier);
  assert.equal(dirty, true, "adding a soldier marks the owning layer dirty");
  dirty = false;
  const token = addGlyph(soldier, { char: "♞", x: 0, y: 0, size: 18 });
  assert.equal(dirty, true, "adding a glyph below a new soldier marks the owning layer dirty");
  dirty = false;
  token.position.set(12, 14);
  assert.equal(dirty, true, "the new glyph transform is watched");
  root.destroy({ children: true });
});

test("minimap terrain cache covers the whole square map and returns 625 cells", () => {
  const grid = createWorldGrid(200);
  const symbols = { sand: ".", oasis: "o", forest: "T", water: "~" };
  const cells = buildMinimapTerrain(grid, symbols);
  assert.equal(cells.length, 625);
  assert.ok(cells.every((cell) => typeof cell.terrain === "string" && typeof cell.glyph === "string"));
  const larger = buildMinimapTerrain(createWorldGrid(400), symbols);
  assert.equal(larger.length, 625);
});


test("nearest combat target uses squared distance, honours range and skips defeated/friendly entities", () => {
  const source = { x: 0, y: 0, team: "player" };
  const candidates = [
    { id: "friend", x: 1, y: 0, team: "player", health: 100 },
    { id: "dead", x: 2, y: 0, team: "enemy", health: 0 },
    { id: "far", x: 20, y: 0, team: "enemy", health: 100 },
    { id: "nearest", x: 3, y: 4, team: "enemy", health: 100 },
    { id: "other", x: 0, y: 9, team: "enemy", health: 100 }
  ];
  assert.equal(nearestCombatTarget(source, candidates, 8)?.id, "nearest");
  assert.equal(nearestCombatTarget(source, candidates, 4), undefined);
  assert.equal(nearestCombatTarget(source, candidates, Infinity)?.id, "nearest");
});
