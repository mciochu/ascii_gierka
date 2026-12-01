import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Container, Graphics } from "pixi.js";
import { drawTeutonicAsset, TEUTONIC_ASSET_KINDS, UNIT_SYMBOLS } from "../src/engine/teutonic-art.ts";
import { addGlyph, applyGlyphClipBounds, clipGlyphRecord, setGlyphTreeTerrainLift } from "../src/engine/glyph.ts";
import { unitSpawnPosition } from "../src/engine/unit-spawn.ts";
import { expandLegacyUnitRecords } from "../src/engine/unit-save-migration.ts";

test("ordinary troop types are drawn with one clear glyph", () => {
  for (const kind of ["spearman", "sergeant", "crossbowman", "archer", "cavalry", "villager", "banner-bearer"]) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.78 });
    assert.equal(result.category, "unit", kind + " is a troop");
    assert.equal(result.glyphs, 1, kind + " uses one symbol");
    assert.equal(parent.children.length, 2, kind + " creates a ground shadow and one visible mark");
    parent.destroy({ children: true });
  }
});

test("elite troop types may use one small heraldic accent", () => {
  for (const kind of ["knight", "priest", "lord", "engineer", "miner", "scout"]) {
    const parent = new Container();
    const result = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.78 });
    assert.equal(result.category, "unit", kind + " is a troop");
    assert.ok(result.glyphs >= 1 && result.glyphs <= 2, kind + " stays within two glyphs");
    assert.equal(parent.children.length, result.glyphs + 1);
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

test("2.5D buildings have grounded shadows, stacked facades and a raised roof", () => {
  const parent = new Container();
  drawTeutonicAsset(parent, "keep", 0, 0, { scale: 0.94, footprint: { width: 5, height: 5 } });
  const marks = parent.children.filter((child) => child.glyphRecords);
  const lifts = marks.flatMap((mark) => mark.glyphRecords.map((record) => record.visualLift));
  assert.ok(lifts.includes(0), "ground shadows stay on the footprint plane");
  assert.ok(lifts.some((lift) => lift >= 30), "the roof is visibly raised above the ground");
  assert.ok(lifts.some((lift) => lift > 0 && lift < 30), "facades have intermediate vertical layers");
  parent.destroy({ children: true });
});

test("units have a ground shadow and a lifted upright glyph", () => {
  const parent = new Container();
  drawTeutonicAsset(parent, "spearman", 0, 0, { scale: 0.94 });
  const marks = parent.children.filter((child) => child.glyphRecords);
  const lifts = marks.flatMap((mark) => mark.glyphRecords.map((record) => record.visualLift));
  assert.ok(lifts.includes(0));
  assert.ok(lifts.includes(5));
  parent.destroy({ children: true });
});

test("terrain elevation adds to authored height without changing glyph coordinates", () => {
  const parent = new Container();
  const glyph = addGlyph(parent, { char: "♞", x: 10, y: 20, size: 18, visualLift: 5 });
  setGlyphTreeTerrainLift(parent, 9);
  assert.equal(glyph.position.x, 10);
  assert.equal(glyph.position.y, 20);
  assert.equal(glyph.glyphRecords[0]?.visualLift, 14);
  const inherited = addGlyph(parent, { char: "⚑", x: 12, y: 18, size: 10, visualLift: 2 });
  assert.equal(inherited.glyphRecords[0]?.visualLift, 11);
  setGlyphTreeTerrainLift(parent, 0);
  assert.equal(glyph.glyphRecords[0]?.visualLift, 5);
  assert.equal(inherited.glyphRecords[0]?.visualLift, 2);
  parent.destroy({ children: true });
});


test("combined entity renderer sorts buildings and units in one depth layer", async () => {
  const world = await readFile(new URL("../src/engine/world.ts", import.meta.url), "utf8");
  const graph = await readFile(new URL("../src/engine/render-graph.ts", import.meta.url), "utf8");
  assert.match(world, /entitiesLayer\.sortableChildren = true/);
  assert.match(world, /structures: entitiesLayer,[\s\S]*actors: entitiesLayer/);
  assert.match(graph, /root: layers\.structures/);
  assert.doesNotMatch(graph, /root: layers\.actors/);
});


test("dimetric GPU footprint clipping keeps building glyphs inside projected map bounds", async () => {
  const source = await readFile(new URL("../src/engine/glyph-batch.ts", import.meta.url), "utf8");
  assert.match(source, /const INSTANCE_FLOATS = 36/);
  assert.match(source, /aInstanceClip/);
  assert.match(source, /aInstanceSourceRect/);
  assert.match(source, /vec2\(vSourcePosition\.x, vSourcePosition\.y \* \(uFlatProjection > 0\.5 \? 1\.0 : 2\.0\)\)/);
  assert.match(source, /mapPoint\.x < vClipBounds\.x/);
  assert.match(source, /mapPoint\.y < vClipBounds\.y/);
});



test("the agreed unit roster uses distinct one- or two-symbol markings", () => {
  const expected = {
    pikeman: "╫", slinger: "o", "arab-swordsman": "‡", "fire-thrower": "*", "black-monk": "¶",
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
      assert.ok(result.glyphs <= 110, kind + " stays within the 2.5D silhouette budget");
      assert.equal(parent.children.length, result.glyphs, kind + " reports every rendered mark");
    }
    parent.destroy({ children: true });
  }
  const average = glyphCounts.reduce((sum, count) => sum + count, 0) / glyphCounts.length;
  assert.ok(average <= 55, "average 2.5D building stays within the sparse extrusion budget (" + average.toFixed(1) + " glyphs)");

  const plain = new Container();
  const plainStats = drawTeutonicAsset(plain, "keep", 0, 0, { scale: 0.9 });
  const decorated = new Container();
  const decoratedStats = drawTeutonicAsset(decorated, "keep", 0, 0, { scale: 0.9, heraldry: true });
  assert.equal(decoratedStats.glyphs, plainStats.glyphs + 1, "heraldry is opt-in, not added to every structure");
  plain.destroy({ children: true });
  decorated.destroy({ children: true });
});


test("building glyphs form a regular grid and stay inside their reserved footprint", () => {
  const footprintOptions = [
    { width: 1, height: 1 }, { width: 2, height: 2 }, { width: 3, height: 3 },
    { width: 4, height: 3 }, { width: 4, height: 4 }, { width: 5, height: 5 }
  ];
  const unitKinds = new Set([
    "knight", "sergeant", "spearman", "crossbowman", "archer", "cavalry", "villager",
    "priest", "lord", "banner-bearer", "scout", "engineer", "miner", "messenger",
    "swordsman", "maceman", "slave", "assassin", "raider", "arab-archer", "horse-archer",
    "pikeman", "slinger", "arab-swordsman", "fire-thrower", "black-monk", "ladderman", "war-dog"
  ]);
  for (const kind of TEUTONIC_ASSET_KINDS.filter(kind => !unitKinds.has(kind))) {
    for (const footprint of footprintOptions) {
      const parent = new Container();
      const stats = drawTeutonicAsset(parent, kind, 0, 0, {
        scale: 1, footprint, label: "NIE RYSUJ TEKSTU POZA"
      });
      assert.deepEqual(stats.worldBounds, {
        width: footprint.width * 25, height: footprint.height * 25
      }, kind + " exposes its true bounds");
      assert.equal(parent.children.length, stats.glyphs);
      for (const child of parent.children) {
        const fontSize = child.fontSize;
        assert.ok(Number.isFinite(fontSize) && fontSize > 0, kind + " has valid glyph size");
        assert.ok(Math.abs(child.position.x) + fontSize / 2 <= stats.worldBounds.width / 2 + 0.001,
          kind + " glyph stays inside horizontal footprint");
        assert.ok(Math.abs(child.position.y) + fontSize / 2 <= stats.worldBounds.height / 2 + 0.001,
          kind + " glyph stays inside vertical footprint");
      }
      parent.destroy({ children: true });
    }
  }
});

test("building labels no longer add glyphs outside the footprint", () => {
  const plain = new Container();
  const labelled = new Container();
  const a = drawTeutonicAsset(plain, "keep", 0, 0, { footprint: { width: 5, height: 5 } });
  const b = drawTeutonicAsset(labelled, "keep", 0, 0, {
    footprint: { width: 5, height: 5 }, label: "DONŻON POZA SIATKĄ"
  });
  assert.equal(a.glyphs, b.glyphs);
  assert.equal(plain.children.length, labelled.children.length);
  plain.destroy({ children: true });
  labelled.destroy({ children: true });
});


test("GPU quads are hard-clipped to each exact footprint, including legacy vertical offsets", () => {
  const footprintOptions = [
    { width: 1, height: 1 }, { width: 2, height: 2 }, { width: 3, height: 3 },
    { width: 4, height: 3 }, { width: 4, height: 4 }, { width: 5, height: 5 }
  ];
  const unitKinds = new Set([
    "knight", "sergeant", "spearman", "crossbowman", "archer", "cavalry", "villager",
    "priest", "lord", "banner-bearer", "scout", "engineer", "miner", "messenger",
    "swordsman", "maceman", "slave", "assassin", "raider", "arab-archer", "horse-archer",
    "pikeman", "slinger", "arab-swordsman", "fire-thrower", "black-monk", "ladderman", "war-dog"
  ]);

  for (const kind of TEUTONIC_ASSET_KINDS.filter(kind => !unitKinds.has(kind))) {
    for (const footprint of footprintOptions) {
      const parent = new Container();
      // Negative y reproduces the old world.ts draw calls that previously leaked outside.
      drawTeutonicAsset(parent, kind, 0, -4, { scale: 0.94, footprint });
      const clip = {
        left: -footprint.width * 12.5 + 1.5,
        top: -footprint.height * 12.5 + 1.5,
        right: footprint.width * 12.5 - 1.5,
        bottom: footprint.height * 12.5 - 1.5
      };
      applyGlyphClipBounds(parent, clip);
      let visibleGlyphs = 0;
      for (const child of parent.children) {
        if (!child.glyphRecords) continue;
        for (const record of child.glyphRecords) {
          const geometry = clipGlyphRecord(record);
          // A glyph fully outside an intentionally undersized test footprint is dropped entirely.
          if (!geometry) continue;
          visibleGlyphs += 1;
          const centerX = child.position.x + record.offsetX;
          const centerY = child.position.y + record.offsetY;
          assert.ok(centerX + geometry.left >= clip.left - 1e-6, kind + " left edge is inside");
          assert.ok(centerX + geometry.right <= clip.right + 1e-6, kind + " right edge is inside");
          assert.ok(centerY + geometry.top >= clip.top - 1e-6, kind + " top edge is inside");
          assert.ok(centerY + geometry.bottom <= clip.bottom + 1e-6, kind + " bottom edge is inside");
        }
      }
      assert.ok(visibleGlyphs > 0, kind + " keeps at least one mark visible at this footprint size");
      parent.destroy({ children: true });
    }
  }
});

test("footprint clipping handles extra glyphs added after the main building stamp", () => {
  const parent = new Container();
  drawTeutonicAsset(parent, "keep", 0, -4, { scale: 1, footprint: { width: 5, height: 5 } });
  const clip = { left: -61, top: -61, right: 61, bottom: 61 };
  applyGlyphClipBounds(parent, clip);
  // An add-on deliberately placed after clipping still inherits the same hard boundary.
  const addon = addGlyph(parent, {
    char: "⚑", x: 64, y: -70, size: 30, color: "#96372f", material: "building"
  });
  const geometry = clipGlyphRecord(addon.glyphRecords[0]);
  assert.ok(geometry);
  assert.ok(addon.position.x + geometry.left >= clip.left - 1e-6);
  assert.ok(addon.position.x + geometry.right <= clip.right + 1e-6);
  assert.ok(addon.position.y + geometry.top >= clip.top - 1e-6);
  assert.ok(addon.position.y + geometry.bottom <= clip.bottom + 1e-6);
  parent.destroy({ children: true });
});
