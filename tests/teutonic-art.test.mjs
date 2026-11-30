import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Container, Graphics } from "pixi.js";
import { drawTeutonicAsset, TEUTONIC_ASSET_KINDS } from "../src/engine/teutonic-art.ts";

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

[executed on device: vps-d5543227 (f98401a2-4f25-449c-a7ff-f53738afd282)]