import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Container } from "pixi.js";
import {
  drawTeutonicAsset,
  TEUTONIC_ASSET_KINDS,
  TEUTONIC_PALETTE
} from "../src/engine/teutonic-art.ts";

const unitKinds = new Set([
  "knight", "sergeant", "spearman", "crossbowman", "archer", "cavalry", "villager",
  "priest", "lord", "banner-bearer", "scout", "engineer", "miner", "messenger"
]);

test("Teutonic catalogue contains the complete medieval asset set", () => {
  assert.ok(TEUTONIC_ASSET_KINDS.length >= 60);
  assert.equal(new Set(TEUTONIC_ASSET_KINDS).size, TEUTONIC_ASSET_KINDS.length);
  for (const required of [
    "keep", "barbican", "watchtower", "gate", "monastery", "cathedral",
    "woodcutter", "quarry", "mine", "mill", "smithy", "market",
    "trebuchet", "mangonel", "siege-tower", "battering-ram",
    "knight", "spearman", "crossbowman", "cavalry", "lord"
  ]) assert.ok(TEUTONIC_ASSET_KINDS.includes(required), required);
});

test("ordinary troop types are individual one-glyph tokens", () => {
  for (const kind of ["sergeant", "spearman", "crossbowman", "archer", "cavalry", "villager", "banner-bearer"]) {
    const parent = new Container();
    const stats = drawTeutonicAsset(parent, kind, 120, 80, { faction: "order", scale: 0.78 });
    assert.equal(stats.category, "unit", kind);
    assert.equal(stats.glyphs, 1, kind);
    assert.equal(parent.children.length, 1, kind);
    assert.ok(parent.children.every(child => Number.isFinite(child.position.x) && Number.isFinite(child.position.y)));
    parent.destroy({ children: true });
  }
});

test("elite troops use no more than one small distinguishing accent", () => {
  for (const kind of ["knight", "priest", "lord", "scout", "engineer", "miner"]) {
    const parent = new Container();
    const stats = drawTeutonicAsset(parent, kind, 0, 0, { scale: 0.78 });
    assert.equal(stats.category, "unit", kind);
    assert.ok(stats.glyphs >= 1 && stats.glyphs <= 2, kind);
    assert.equal(parent.children.length, stats.glyphs, kind);
    parent.destroy({ children: true });
  }
});

test("all building, nature and siege assets have a compact top-down representation", () => {
  for (const kind of TEUTONIC_ASSET_KINDS.filter(kind => !unitKinds.has(kind))) {
    const parent = new Container();
    const stats = drawTeutonicAsset(parent, kind, 120, 80, {
      faction: "order", scale: 0.72, entityId: "art-test:" + kind
    });
    assert.ok(stats.width >= 3, kind);
    assert.ok(stats.height >= 3, kind);
    assert.ok(stats.glyphs >= 10, kind + " has too little visible detail");
    assert.ok(parent.children.length >= 10, kind);
    assert.ok(parent.children.every(child =>
      Number.isFinite(child.position.x) && Number.isFinite(child.position.y)
    ), kind);
    parent.destroy({ children: true });
  }
});

test("knights keep faction-specific heraldic accents", () => {
  const order = new Container();
  const polish = new Container();
  const enemy = new Container();
  drawTeutonicAsset(order, "knight", 0, 0, { faction: "order" });
  drawTeutonicAsset(polish, "knight", 0, 0, { faction: "polish" });
  drawTeutonicAsset(enemy, "knight", 0, 0, { faction: "enemy" });
  assert.ok(order.children.some(child => child.text === "✠"));
  assert.ok(polish.children.some(child => child.text === "♞"));
  assert.ok(enemy.children.some(child => child.text === "⚑"));
  assert.notEqual(order.children[0].style.fill, polish.children[0].style.fill);
  assert.notEqual(polish.children[0].style.fill, enemy.children[0].style.fill);
  order.destroy({ children: true });
  polish.destroy({ children: true });
  enemy.destroy({ children: true });
});

test("top-down silhouettes and roof materials are explicitly authored", async () => {
  const art = await readFile(new URL("../src/engine/teutonic-art.ts", import.meta.url), "utf8");
  assert.match(art, /const TOP_DOWN_STAMPS/);
  assert.match(art, /function drawTopDownStructure/);
  assert.match(art, /STRUCTURE_STAMPS/);
  assert.ok(art.includes("qQqQ"));
  assert.ok(art.includes("eEeE"));
  assert.ok(art.includes("fFfF"));
  assert.doesNotMatch(art, /compressAssetGlyphs|const slateRoofs|const clayRoofs|const thatchedRoofs/);

  for (const key of ["stone", "brick", "plaster", "roof", "tile", "thatch", "timber", "window"]) {
    assert.match(TEUTONIC_PALETTE[key], /^#[0-9a-f]{6}$/i, key);
  }
  assert.notEqual(TEUTONIC_PALETTE.stone, TEUTONIC_PALETTE.timber);
  assert.notEqual(TEUTONIC_PALETTE.roof, TEUTONIC_PALETTE.tile);
  assert.notEqual(TEUTONIC_PALETTE.plaster, TEUTONIC_PALETTE.brick);
});

test("world formations use one sign per soldier and buildings use the redesigned asset library", async () => {
  const world = await readFile(new URL("../src/engine/world.ts", import.meta.url), "utf8");
  assert.ok(world.includes('import { drawTeutonicAsset, type TeutonicAssetKind } from "./teutonic-art";'));
  assert.ok(world.includes('const visibleCount = Math.max(1, Math.min(16, Math.round(count)))'));
  assert.ok(world.includes('scale: 0.78, faction'));
  assert.ok(world.includes('const townArt: Record<TownBuildingType, TeutonicAssetKind>'));
  assert.ok(world.includes('const productionArt: Record<LogisticsBuildingType, TeutonicAssetKind>'));
  assert.ok(world.includes('drawTeutonicAsset(group, "keep"'));
  assert.ok(world.includes('isGate ? "gate" : "wall"'));
});

test("building footprints use one subtle one-pixel vector perimeter", async () => {
  const world = await readFile(new URL("../src/engine/world.ts", import.meta.url), "utf8");
  assert.ok(world.includes("function drawFootprintOutline("));
  assert.ok(world.includes("new Graphics()"));
  assert.ok(world.includes("outline.rect("));
  assert.ok(world.includes("width: 1"));
  assert.ok(!world.includes('add("┌"'));
  assert.ok(!world.includes('add("─"'));
});

test("interface styling remains in the same restrained medieval material palette", async () => {
  const css = await readFile(new URL("../src/style.css", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(css.includes("--oxblood: #96372f"));
  assert.ok(css.includes("--gold: #d1b16e"));
  assert.ok(css.includes("linear-gradient(180deg, #191811"));
  assert.ok(css.includes("@media (max-width: 940px)"));
  assert.ok(!css.toLowerCase().includes("#00e5ff"));
  assert.ok(!css.toLowerCase().includes("#00ff9d"));
  assert.ok(html.includes("POGRANICZE PRUSKIE"));
  assert.ok(html.includes("ROK PAŃSKI 1320"));
});

[executed on device: vps-d5543227 (f98401a2-4f25-449c-a7ff-f53738afd282)]