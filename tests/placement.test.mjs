import test from "node:test";
import assert from "node:assert/strict";
import { createWorldGrid, tileAt, worldToCell } from "../src/engine/grid.ts";
import {
  buildingFootprintForId, resolveFootprintPlacement, reserveBuildingFootprint,
  releaseBuildingFootprint, rebuildBuildingFootprints
} from "../src/engine/placement.ts";

test("mapa Stronghold ma jedną kwadratową siatkę 200 × 200 z 40 000 pól", () => {
  const grid = createWorldGrid();
  assert.equal(grid.columns, 200);
  assert.equal(grid.rows, 200);
  assert.equal(grid.tiles.length, 40000);
  assert.equal(grid.tileWidth, 25);
  assert.equal(grid.tileHeight, 25);
  assert.equal(grid.columns * grid.tileWidth, 5000);
  assert.equal(grid.rows * grid.tileHeight, 5000);
});

test("silnik siatki obsługuje przyszłe kwadratowe mapy 400 × 400 i 800 × 800", () => {
  const medium = createWorldGrid(400);
  assert.equal(medium.tiles.length, 160000);
  assert.equal(medium.columns, 400);
  assert.equal(medium.rows, 400);
  const large = createWorldGrid(800);
  assert.equal(large.tiles.length, 640000);
  assert.equal(large.columns, 800);
  assert.equal(large.rows, 800);
});

test("footprint blokuje wszystkie komórki budynku i ścieżkę jednostek", () => {
  const grid = createWorldGrid();
  const size = buildingFootprintForId("keep");
  assert.deepEqual(size, { width: 8, height: 8 });
  let placement = null;
  for (const tile of grid.tiles) {
    placement = resolveFootprintPlacement(grid, tile.col, tile.row, size);
    if (placement) break;
  }
  assert.ok(placement);
  const keep = { id: "keep-test", kind: "building", x: placement.center.x, y: placement.center.y };
  assert.equal(reserveBuildingFootprint(grid, keep, placement), true);
  assert.equal(keep.footprintWidth, 8);
  assert.equal(keep.footprintHeight, 8);
  for (const cell of placement.cells) {
    const reserved = tileAt(grid, cell.col, cell.row);
    assert.equal(reserved?.structureId, keep.id);
    assert.equal(reserved?.walkable, false);
    assert.equal(reserved?.buildable, false);
  }
  assert.equal(resolveFootprintPlacement(grid, placement.col + 2, placement.row + 2, size), null);
  assert.equal(releaseBuildingFootprint(grid, keep), true);
  for (const cell of placement.cells) {
    const restored = tileAt(grid, cell.col, cell.row);
    assert.equal(restored?.structureId, null);
    assert.equal(restored?.walkable, restored?.naturalWalkable);
    assert.equal(restored?.buildable, restored?.naturalBuildable);
  }
});

test("footprint nie może wyjść poza krawędź mapy ani wejść na forteczną barierę", () => {
  const grid = createWorldGrid();
  assert.equal(resolveFootprintPlacement(grid, 0, 0, { width: 5, height: 5 }), null);
  const candidate = grid.tiles.find((tile) => tile.buildable && tile.walkable);
  assert.ok(candidate);
  candidate.fortificationId = "wall-test";
  assert.equal(resolveFootprintPlacement(grid, candidate.col, candidate.row, { width: 1, height: 1 }), null);
});

test("budynki surowcowe mogą wykorzystać odpowiadające im pola złoża", () => {
  const grid = createWorldGrid();
  const deposit = grid.tiles.find((tile) => tile.terrain === "stone");
  assert.ok(deposit);
  const placement = resolveFootprintPlacement(grid, deposit.col, deposit.row, { width: 1, height: 1 }, "stone");
  assert.ok(placement);
  assert.equal(resolveFootprintPlacement(grid, deposit.col, deposit.row, { width: 1, height: 1 }), null);
});

test("odbudowa zajętości z zapisu nie używa starych indeksów komórek", () => {
  const grid = createWorldGrid();
  const original = grid.tiles.find((tile) => tile.buildable && tile.walkable);
  assert.ok(original);
  const entity = { id: "hovel-1", kind: "building", x: 1200, y: 800 };
  const cell = worldToCell(grid, entity);
  assert.ok(cell);
  rebuildBuildingFootprints(grid, [entity]);
  assert.ok(entity.footprintCol !== undefined);
  assert.ok(grid.tiles.some((tile) => tile.structureId === entity.id));
});
