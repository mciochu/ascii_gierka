import { Container } from "pixi.js";
import { addGlyph } from "../src/engine/glyph.ts";
import { watchGlyphLayer } from "../src/engine/glyph-invalidation.ts";
import { buildMinimapTerrain } from "../src/engine/minimap.ts";
import { createWorldGrid } from "../src/engine/grid.ts";
import { nearestCombatTarget } from "../src/engine/combat-targeting.ts";

const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;
const measure = (work, rounds = 20) => {
  const values = [];
  for (let index = 0; index < rounds; index += 1) {
    const start = performance.now();
    work(index);
    values.push(performance.now() - start);
  }
  return {
    meanMs: Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3)),
    p95Ms: Number(percentile(values, 0.95).toFixed(3))
  };
};

function countGlyphs(node) {
  let count = node.glyphRecords?.length ?? 0;
  for (const child of node.children) if (child instanceof Container) count += countGlyphs(child);
  return count;
}

const terrain = new Container();
for (let index = 0; index < 40_000; index += 1) {
  addGlyph(terrain, { char: ".", x: index % 200, y: Math.floor(index / 200), size: 10, color: "#777777" });
}
const oldFullTerrainScan = measure(() => countGlyphs(terrain), 30);
let terrainDirty = true;
watchGlyphLayer(terrain, () => { terrainDirty = true; });
terrainDirty = false;
const newStaticLayerChecks = measure(() => {
  if (terrainDirty) {
    countGlyphs(terrain);
    terrainDirty = false;
  }
}, 300);

const actors = new Container();
const movingGlyphs = Array.from({ length: 240 }, (_, index) => addGlyph(actors, {
  char: "†", x: index * 2, y: index, size: 16, color: "#ddddcc"
}));
let actorsDirty = true;
watchGlyphLayer(actors, () => { actorsDirty = true; });
const actorLayerRefresh = measure((frame) => {
  for (let index = 0; index < movingGlyphs.length; index += 1) {
    movingGlyphs[index].position.set(index * 2 + frame * 0.2, index + frame * 0.1);
  }
  if (actorsDirty) {
    countGlyphs(actors);
    actorsDirty = false;
  }
}, 100);

const grid = createWorldGrid(200);
const symbols = { sand: "·", oasis: "❧", forest: "♣", water: "≈", hill: "﹏", cliff: "▲", stone: "◈", iron: "◆", tar: "◉", moat: "⌁", "moat-plan": "░" };
const oldMinimapRebuild = measure(() => {
  const cells = [];
  for (let miniRow = 0; miniRow < 25; miniRow += 1) {
    for (let miniCol = 0; miniCol < 25; miniCol += 1) {
      const counts = new Map();
      for (let row = miniRow * 4; row < miniRow * 4 + 4; row += 1) {
        for (let col = miniCol * 4; col < miniCol * 4 + 4; col += 1) {
          const tile = grid.tiles[row * grid.columns + col];
          if (tile) counts.set(tile.terrain, (counts.get(tile.terrain) ?? 0) + 1);
        }
      }
      const terrainType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "sand";
      cells.push({ terrain: terrainType, glyph: symbols[terrainType] ?? "·" });
    }
  }
}, 30);
const cachedMinimap = buildMinimapTerrain(grid, symbols, 25);
const cachedMinimapOverlay = measure(() => cachedMinimap.map((cell) => ({ ...cell })), 300);

const friendlyUnits = Array.from({ length: 160 }, (_, index) => ({ x: index * 3, y: index * 1.5, team: "player" }));
const hostileUnits = Array.from({ length: 160 }, (_, index) => ({
  id: "enemy-" + index, x: (index * 17) % 700, y: (index * 29) % 700,
  team: "enemy", health: 100
}));
const oldCombatTargeting = measure(() => {
  for (const unit of friendlyUnits) {
    hostileUnits
      .filter((candidate) => candidate.health > 0 && candidate.team !== unit.team)
      .map((candidate) => ({ candidate, distance: Math.hypot(candidate.x - unit.x, candidate.y - unit.y) }))
      .filter((entry) => entry.distance <= 180)
      .sort((left, right) => left.distance - right.distance)[0]?.candidate;
  }
}, 40);
const newCombatTargeting = measure(() => {
  for (const unit of friendlyUnits) nearestCombatTarget(unit, hostileUnits, 180);
}, 40);

const report = {
  environment: { runtime: process.version, map: "200x200", terrainGlyphs: 40_000, movingActorGlyphs: movingGlyphs.length },
  sceneUpdate: { fullTerrainTraversal: oldFullTerrainScan, dirtyStaticLayerCheck: newStaticLayerChecks, dynamicActorLayerRefresh: actorLayerRefresh },
  minimap: { fullTerrainRebuild: oldMinimapRebuild, cachedOverlayCopy: cachedMinimapOverlay },
  combatTargeting: { oldFilterMapSort: oldCombatTargeting, onePassSquaredDistance: newCombatTargeting },
  interpretation: "CPU-side synthetic benchmark for the exact scene invalidation and minimap algorithms; it does not measure GPU rasterization or browser FPS."
};
console.log(JSON.stringify(report, null, 2));
terrain.destroy({ children: true });
actors.destroy({ children: true });
