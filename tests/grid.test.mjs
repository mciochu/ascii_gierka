import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorldGrid,
  findGridPath,
  GRID_PIVOT,
  isBuildableAtWorld,
  isWorldPointInViewport,
  isWalkableAtWorld,
  tileAt,
  worldPositionForCell,
  worldToCell,
  viewportToWorld,
  viewportToWorldOnTerrain,
  worldToViewport
} from '../src/engine/grid.ts';

test('siatka z góry ma stały rozmiar i mapuje komórki na świat', () => {
  const grid = createWorldGrid();
  assert.equal(grid.columns, 200);
  assert.equal(grid.rows, 200);
  assert.equal(grid.tiles.length, 40000);
  for (const [col, row] of [[0, 41], [40, 0], [58, 71], [199, 199], [37, 45]]) {
    const world = worldPositionForCell(grid, col, row);
    assert.ok(world);
    const cell = worldToCell(grid, world);
    assert.equal(cell?.col, col);
    assert.equal(cell?.row, row);
  }
});

test('wszystkie 40 000 pól mieszczą się w kwadratowym świecie i mapują się w obie strony', () => {
  const grid = createWorldGrid();
  for (const tile of grid.tiles) {
    const point = worldPositionForCell(grid, tile.col, tile.row);
    assert.ok(point);
    assert.ok(point.x >= 0 && point.x <= 5000, 'x poza mapą: ' + tile.col + ',' + tile.row);
    assert.ok(point.y >= 0 && point.y <= 5000, 'y poza mapą: ' + tile.col + ',' + tile.row);
    const resolved = worldToCell(grid, point);
    assert.equal(resolved?.col, tile.col, 'kolumna ' + tile.col + ',' + tile.row);
    assert.equal(resolved?.row, tile.row, 'wiersz ' + tile.col + ',' + tile.row);
  }
  assert.equal(worldToCell(grid, { x: 0, y: 0 })?.col, 0);
  assert.equal(worldToCell(grid, { x: 4990, y: 4990 })?.row, 199);
  assert.equal(worldToCell(grid, { x: 5000, y: 5000 }), null);
});

test('świat ma fizyczne typy terenu, zróżnicowaną wysokość i pola nieprzechodnie', () => {
  const grid = createWorldGrid();
  const terrain = new Set(grid.tiles.map((tile) => tile.terrain));
  assert.ok(terrain.has('sand'));
  assert.ok(terrain.has('oasis'));
  assert.ok(terrain.has('forest'));
  assert.ok(terrain.has('water'));
  assert.ok(terrain.has('cliff'));
  assert.ok(terrain.has('stone'));
  assert.ok(terrain.has('iron'));
  assert.ok(terrain.has('tar'));
  assert.ok(grid.tiles.some((tile) => tile.elevation > 1));
  assert.ok(grid.tiles.some((tile) => tile.terrain === 'water' && !tile.walkable));
  assert.ok(grid.tiles.some((tile) => tile.terrain === 'forest' && tile.walkable && !tile.buildable));
  assert.ok(grid.tiles.some((tile) => tile.terrain === 'cliff' && !tile.buildable));
});

test('woda i klify blokują ruch, a oaza dopuszcza budowanie', () => {
  const grid = createWorldGrid();
  const water = grid.tiles.find((tile) => tile.terrain === 'water');
  const cliff = grid.tiles.find((tile) => tile.terrain === 'cliff');
  const oasis = grid.tiles.find((tile) => tile.terrain === 'oasis');
  assert.ok(water && cliff && oasis);
  const waterPoint = worldPositionForCell(grid, water.col, water.row);
  const cliffPoint = worldPositionForCell(grid, cliff.col, cliff.row);
  const oasisPoint = worldPositionForCell(grid, oasis.col, oasis.row);
  assert.ok(waterPoint && cliffPoint && oasisPoint);
  assert.equal(isWalkableAtWorld(grid, waterPoint), false);
  assert.equal(isWalkableAtWorld(grid, cliffPoint), false);
  assert.equal(isBuildableAtWorld(grid, oasisPoint), true);
});

test('wszystkie początkowe budynki i pojedyncze jednostki leżą na przechodnich polach', () => {
  const grid = createWorldGrid();
  const starts = [
    ['keep', { x: 1190, y: 915 }],
    ['barracks', { x: 930, y: 760 }],
    ['mill', { x: 1455, y: 1100 }],
    ['storehouse', { x: 875, y: 1100 }],
    ['guard', { x: 1090, y: 660 }],
    ['archers', { x: 1515, y: 825 }],
    ['riders', { x: 775, y: 1300 }],
    ['raiders', { x: 2150, y: 1050 }]
  ];
  for (const [name, point] of starts) {
    assert.equal(isWalkableAtWorld(grid, point), true, name);
  }
});

test('każde pole przechodnie należy do tej samej sieci dróg', () => {
  const grid = createWorldGrid();
  const walkableCount = grid.tiles.filter((tile) => tile.walkable).length;
  const first = grid.tiles.find((tile) => tile.walkable);
  assert.ok(first);
  const queue = [first];
  const visited = new Set([first.row * grid.columns + first.col]);
  const directions = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    for (const [dc, dr] of directions) {
      const col = current.col + dc;
      const row = current.row + dr;
      const next = tileAt(grid, col, row);
      if (!next?.walkable) continue;
      if (dc !== 0 && dr !== 0) {
        if (!tileAt(grid, current.col + dc, current.row)?.walkable ||
            !tileAt(grid, current.col, current.row + dr)?.walkable) continue;
      }
      const key = row * grid.columns + col;
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push(next);
    }
  }
  assert.equal(visited.size, walkableCount);
});

test('zabudowa jest blokowana na lesie, wodzie, klifach i złożach', () => {
  const grid = createWorldGrid();
  for (const type of ['forest', 'water', 'cliff', 'stone', 'iron', 'tar']) {
    const tile = grid.tiles.find((candidate) => candidate.terrain === type);
    assert.ok(tile);
    const point = worldPositionForCell(grid, tile.col, tile.row);
    assert.ok(point);
    assert.equal(isBuildableAtWorld(grid, point), false, type);
  }
  const sand = grid.tiles.find((tile) => tile.terrain === 'sand');
  const oasis = grid.tiles.find((tile) => tile.terrain === 'oasis');
  assert.ok(sand && oasis);
  assert.equal(isBuildableAtWorld(grid, worldPositionForCell(grid, sand.col, sand.row)), true);
  assert.equal(isBuildableAtWorld(grid, worldPositionForCell(grid, oasis.col, oasis.row)), true);
});

test('wyznaczanie trasy omija pola nieprzechodnie', () => {
  const grid = createWorldGrid();
  const route = findGridPath(grid, { x: 1090, y: 660 }, { x: 2380, y: 900 });
  assert.ok(route);
  assert.ok(route.length > 0);
  for (const point of route) assert.equal(isWalkableAtWorld(grid, point), true);
});

test('wyznaczanie trasy nie przecina narożników dwóch zablokowanych pól', () => {
  const grid = createWorldGrid();
  grid.tiles = grid.tiles.map((tile) => ({ ...tile, walkable: false, buildable: false }));
  const start = tileAt(grid, 50, 50);
  const target = tileAt(grid, 51, 51);
  const sideA = tileAt(grid, 51, 50);
  const sideB = tileAt(grid, 50, 51);
  assert.ok(start && target && sideA && sideB);
  start.walkable = true;
  target.walkable = true;
  const startPoint = worldPositionForCell(grid, start.col, start.row);
  const targetPoint = worldPositionForCell(grid, target.col, target.row);
  assert.ok(startPoint && targetPoint);
  assert.equal(findGridPath(grid, startPoint, targetPoint), null);
  sideA.walkable = true;
  sideB.walkable = true;
  assert.ok(findGridPath(grid, startPoint, targetPoint));
});

test('kamera zachowuje dokładne mapowanie dimetryczne i odwracalność projekcji 2.5D', () => {
  const camera = { position: { x: 640, y: 360 }, pivot: GRID_PIVOT, zoom: 0.62 };
  const points = [
    { x: 1300, y: 900 },
    { x: 1090, y: 660 },
    { x: 1515, y: 825 },
    { x: 2200, y: 1200 }
  ];
  for (const point of points) {
    const viewport = worldToViewport(point, camera);
    const restored = viewportToWorld(viewport, camera);
    assert.ok(Math.abs(restored.x - point.x) < 1e-9);
    assert.ok(Math.abs(restored.y - point.y) < 1e-9);
  }
});

test('odwrotne mapowanie myszy usuwa render-only wysokość terenu', () => {
  const grid = createWorldGrid();
  const tile = grid.tiles.find((candidate) => candidate.walkable && candidate.elevation > 0);
  assert.ok(tile);
  const logicPoint = worldPositionForCell(grid, tile.col, tile.row);
  assert.ok(logicPoint);
  const rise = tile.elevation * grid.heightStep;
  const camera = { position: { x: 640, y: 360 }, pivot: GRID_PIVOT, zoom: 0.62 };

  // A visually raised object is displaced on screen only; inverse mapping restores its
  // original simulation point so building placement and selection stay grid-aligned.
  const raisedMapPoint = {
    x: logicPoint.x - Math.SQRT2 * rise,
    y: logicPoint.y - Math.SQRT2 * rise
  };
  const raisedScreen = worldToViewport(raisedMapPoint, camera);
  const restored = viewportToWorldOnTerrain(raisedScreen, camera, grid, false);
  assert.ok(Math.abs(restored.x - logicPoint.x) < 1e-6);
  assert.ok(Math.abs(restored.y - logicPoint.y) < 1e-6);

  const flattenedMapPoint = { x: logicPoint.x, y: logicPoint.y + rise };
  const flattenedScreen = worldToViewport(flattenedMapPoint, camera);
  const restoredFlat = viewportToWorldOnTerrain(flattenedScreen, camera, grid, true);
  assert.ok(Math.abs(restoredFlat.x - logicPoint.x) < 1e-6);
  assert.ok(Math.abs(restoredFlat.y - logicPoint.y) < 1e-6);
});

test('projekcja 2.5D ustawia osie siatki po przekątnych, bez zmiany ich długości', () => {
  const camera = { position: { x: 0, y: 0 }, pivot: { x: 0, y: 0 }, zoom: 1 };
  const east = worldToViewport({ x: 100, y: 0 }, camera);
  const south = worldToViewport({ x: 0, y: 100 }, camera);
  assert.ok(east.x > 0 && east.y > 0);
  assert.ok(south.x < 0 && south.y > 0);
  assert.ok(Math.abs(east.x + south.x) < 1e-9);
  assert.ok(Math.abs(east.y - south.y) < 1e-9);
  const eastLength = Math.hypot(east.x, east.y);
  const southLength = Math.hypot(south.x, south.y);
  assert.ok(Math.abs(eastLength - southLength) < 1e-9);
});

test('obszary lasu, oazy i złóż mają osiągalne pola z centrum mapy', () => {
  const grid = createWorldGrid();
  for (const type of ['forest', 'oasis', 'iron', 'stone', 'tar']) {
    const tile = grid.tiles.find((candidate) => candidate.terrain === type);
    assert.ok(tile, 'brak terenu: ' + type);
    const point = worldPositionForCell(grid, tile.col, tile.row);
    assert.ok(point);
    const route = findGridPath(grid, { x: 1190, y: 915 }, point);
    assert.ok(route, 'teren poza zasięgiem trasy: ' + type);
  }
});

test('wybór jednostek rozpoznaje krawędzie prostokątnego ekranu', () => {
  const camera = { position: { x: 320, y: 240 }, pivot: GRID_PIVOT, zoom: 0.62 };
  const center = viewportToWorld({ x: 320, y: 240 }, camera);
  const outsideLeft = viewportToWorld({ x: -1, y: 240 }, camera);
  const outsideBottom = viewportToWorld({ x: 320, y: 481 }, camera);
  assert.equal(isWorldPointInViewport(center, camera, { width: 640, height: 480 }), true);
  assert.equal(isWorldPointInViewport(outsideLeft, camera, { width: 640, height: 480 }), false);
  assert.equal(isWorldPointInViewport(outsideBottom, camera, { width: 640, height: 480 }), false);
});


test('A* wybiera objazd przez łatwiejszy teren zamiast krótszej trasy przez gęsty las', () => {
  const grid = createWorldGrid();
  for (let col = 48; col <= 54; col += 1) {
    const tile = tileAt(grid, col, 40);
    assert.ok(tile);
    tile.terrain = 'forest';
    tile.walkable = true;
    tile.buildable = false;
  }
  const start = worldPositionForCell(grid, 47, 40);
  const target = worldPositionForCell(grid, 55, 40);
  assert.ok(start && target);
  const route = findGridPath(grid, start, target);
  assert.ok(route);
  const crossedForest = route.some((point) => worldToCell(grid, point)?.terrain === 'forest');
  assert.equal(crossedForest, false);
});

test('zajęty footprint budynku jest nieprzekraczalną przeszkodą dla A* do celu po drugiej stronie', () => {
  const grid = createWorldGrid();
  const wall = grid.tiles.filter(tile => tile.row === 35 && tile.col >= 45 && tile.col <= 55);
  for (const tile of wall) {
    tile.walkable = false;
    tile.buildable = false;
    tile.structureId = 'large-building';
  }
  const start = worldPositionForCell(grid, 50, 30);
  const target = worldPositionForCell(grid, 50, 40);
  assert.ok(start && target);
  const route = findGridPath(grid, start, target);
  assert.ok(route);
  for (const point of route) {
    const tile = worldToCell(grid, point);
    assert.ok(tile);
    assert.notEqual(tile.structureId, 'large-building');
  }
});
