import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Container, Graphics } from "pixi.js";
import { drawTeutonicAsset, TEUTONIC_ASSET_KINDS, UNIT_SYMBOLS } from "../src/engine/teutonic-art.ts";
import { unitSpawnPosition } from "../src/engine/unit-spawn.ts";
import { expandLegacyUnitRecords } from "../src/engine/unit-save-migration.ts";

test("ordinary troop types are drawn with one clear glyph", () => {
  for (const kind of ["spearman", "sergeant", "crossbowman", "archer", "cavalry", "villager", "banner-bearer"]) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.78 });
    assert.equal(result.category, "unit", kind + " is a troop");
    assert.equal(result.glyphs, 1, kind + " uses one symbol");
    assert.equal(parent.children.length, 1, kind + " creates one visible mark");
    parent.destroy({ children: true });
  }
});

test("elite troop types may use one small heraldic accent", () => {
  for (const kind of ["knight", "priest", "lord", "engineer", "miner", "scout"]) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.78 });
    assert.equal(result.category, "unit", kind + " is a troop");
    assert.ok(result.glyphs >= 1 && result.glyphs <= 2, kind + " stays within two glyphs");
    assert.equal(parent.children.length, result.glyphs);
    parent.destroy({ children: true });
  }
});

test("every declared medieval asset has a renderable top-down or troop representation", () => {
  assert.ok(TEUTONIC_ASSET_KINDS.length >= 60);
  for (const kind of TEUTONIC_ASSET_KINDS) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.9 });
    assert.ok(result.glyphs > 0, kind + " must produce visible marks");
    assert.ok(result.width > 0 && result.height > 0, kind + " must expose dimensions");
    if (result.category === "unit") assert.ok(result.glyphs <= 2, kind + " must remain a compact troop token");
    parent.destroy({ children: true });
  }
});

test("building footprint is a thin vector rectangle, not text border glyphs", async () => {
  const source = await readFile(new URL("../src/engine/world.ts", import.meta.url), "utf8");
  assert.match(source, /new Graphics\(\)/);
  assert.match(source, /outline\.rect\(/);
  assert.match(source, /width: 1/);
  assert.doesNotMatch(source, /add\("┌"|add\("─"|add\("│"/);
});


test("the agreed unit roster uses distinct one- or two-symbol markings", () => {
  const expected = {
    spearman: "†", swordsman: "⚔", maceman: "M", slave: "s", assassin: "!", raider: "R",
    sergeant: "╋", archer: ">", "arab-archer": "»", crossbowman: "╳", scout: "^", cavalry: "♞",
    knight: "♞", "horse-archer": "♞", villager: "♟", priest: "+", engineer: "⚒", miner: "◆",
    messenger: "›", "banner-bearer": "⚑", lord: "♚"
  };
  for (const [kind, glyph] of Object.entries(expected)) {
    assert.equal(UNIT_SYMBOLS[kind]?.glyph, glyph, kind + " has its assigned mark");
    const parent = new Container();
    const asset = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.94 });
    assert.ok(asset.glyphs >= 1 && asset.glyphs <= 2, kind + " uses no more than two marks");
    parent.destroy({ children: true });
  }
});

test("individual unit spawn positions are deterministic and never overlap", () => {
  const points = Array.from({ length: 16 }, (_, index) => unitSpawnPosition(index, 100, 200));
  assert.deepEqual(points[0], { x: 100, y: 200 });
  assert.equal(new Set(points.map((point) => point.x + ":" + point.y)).size, 16);
  assert.deepEqual(points, Array.from({ length: 16 }, (_, index) => unitSpawnPosition(index, 100, 200)));
});


test("legacy squad saves migrate to independent soldiers and retain individual orders", () => {
  const migrated = expandLegacyUnitRecords([{
    id: "guard", count: 3, x: 100, y: 200, health: 80,
    moveTarget: { x: 500, y: 600 },
    movementQueue: [{ x: 500, y: 600 }, { x: 700, y: 800 }]
  }]);
  assert.equal(migrated.length, 3);
  assert.deepEqual(migrated.map((unit) => unit.id), ["guard", "guard-u2", "guard-u3"]);
  assert.ok(migrated.every((unit) => unit.count === undefined));
  assert.equal(new Set(migrated.map((unit) => unit.x + ":" + unit.y)).size, 3);
  assert.deepEqual(migrated[0]?.moveTarget, { x: 500, y: 600 });
  assert.notDeepEqual(migrated[1]?.moveTarget, migrated[0]?.moveTarget);
  assert.ok(Array.isArray(migrated[2]?.movementQueue));
  assert.equal(migrated[2]?.movementQueue.length, 2);
  const enemyWave = expandLegacyUnitRecords([{ id: "bot-raiders-7", count: 2, x: 50, y: 60, health: 100 }]);
  assert.deepEqual(enemyWave.map((unit) => unit.id), ["bot-raiders-7", "bot-raiders-7-u2"]);
});


test("building artwork uses compact silhouettes instead of dense repeated textures", () => {
  const glyphCounts = [];
  for (const kind of TEUTONIC_ASSET_KINDS) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.9 });
    if (result.category !== "unit") {
      glyphCounts.push(result.glyphs);
      assert.ok(result.glyphs <= 40, kind + " stays within a compact glyph budget");
      assert.equal(parent.children.length, result.glyphs, kind + " reports every rendered mark");
    }
    parent.destroy({ children: true });
  }
  const average = glyphCounts.reduce((sum, count) => sum + count, 0) / glyphCounts.length;
  assert.ok(average <= 26, "average building stamp stays sparse (" + average.toFixed(1) + " glyphs)");

  const plain = new Container();
  const plainStats = drawTeutonicAsset(plain, "keep", 0, 0, { scale: 0.9 });
  const decorated = new Container();
  const decoratedStats = drawTeutonicAsset(decorated, "keep", 0, 0, { scale: 0.9, heraldry: true });
  assert.equal(decoratedStats.glyphs, plainStats.glyphs + 1, "heraldry is opt-in, not added to every structure");
  plain.destroy({ children: true });
  decorated.destroy({ children: true });
});
