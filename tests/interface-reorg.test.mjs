import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/interface.css", import.meta.url), "utf8");
test("HUD exposes only one visible instance of each key metric", () => {
  for (const id of ["gold-value", "food-value", "wood-value", "stone-value", "population-value", "popularity-value"]) assert.match(html,new RegExp('id="'+id+'"'));
  for (const id of ["scribe-gold", "scribe-popularity"]) assert.match(html,new RegExp('<div hidden><b id="'+id+'"'));
  assert.match(html,/id="scribe-population" hidden/);
  assert.match(html,/id="scribe-unemployed"/);
});
test("planned buildings are opt-in and status messages remain accessible", () => {
  assert.match(html,/id="show-planned"/);
  assert.match(css,/:not\(:has\(#show-planned:checked\)\) \.build-item\.unavailable \{ display:none/);
  assert.match(html,/id="status-message" role="status" aria-live="polite"/);
  assert.match(css,/\.bottom-hud\.mobile-sheet-closed \{ display:none/);
  assert.match(css,/\.resource b \{[^}]*15px/);
});
