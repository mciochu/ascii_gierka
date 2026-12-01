export type TerrainKind =
  | "sand"
  | "oasis"
  | "forest"
  | "water"
  | "hill"
  | "cliff"
  | "stone"
  | "iron"
  | "tar"
  | "moat"
  | "moat-plan";

export interface GridTile {
  col: number;
  row: number;
  terrain: TerrainKind;
  elevation: number;
  walkable: boolean;
  buildable: boolean;
  /** Building reservation covering this cell, if any. */
  structureId?: string | null;
  /** Fortification occupying this cell, if any. */
  fortificationId?: string | null;
  /** Natural terrain values restored when a building footprint is removed. */
  naturalWalkable?: boolean;
  naturalBuildable?: boolean;
}

export interface WorldGrid {
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  heightStep: number;
  tiles: GridTile[];
}

export interface WorldPoint {
  x: number;
  y: number;
}

export interface MapCameraTransform {
  position: WorldPoint;
  pivot: WorldPoint;
  zoom: number;
}

export const DEFAULT_MAP_SIDE = 200;
export const MAP_SIDE_OPTIONS = [200, 400, 800] as const;
export const TILE_WIDTH = 25;
export const TILE_HEIGHT = 25;
const HEIGHT_STEP = 3;
// Keep the camera home over the established starting settlement as future map sizes expand.
export const GRID_PIVOT = { x: 1300, y: 900 };

const WATER_PATH: WorldPoint[] = [
  { x: 1350, y: 180 },
  { x: 1450, y: 300 },
  { x: 1580, y: 430 },
  { x: 1720, y: 580 },
  { x: 1840, y: 760 },
  { x: 1920, y: 930 },
  { x: 1850, y: 1110 },
  { x: 1710, y: 1270 }
];

const FORESTS = [
  { x: 900, y: 500, rx: 140, ry: 105 },
  { x: 1900, y: 930, rx: 155, ry: 110 },
  { x: 1180, y: 1160, rx: 125, ry: 95 },
  { x: 1700, y: 1410, rx: 145, ry: 115 }
];

function hash(col: number, row: number): number {
  let value = Math.imul(col + 17, 374761393) + Math.imul(row + 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

function distanceToSegment(point: WorldPoint, start: WorldPoint, end: WorldPoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function distanceToPath(point: WorldPoint, path: WorldPoint[]): number {
  let nearest = Infinity;
  for (let index = 0; index < path.length - 1; index += 1) {
    nearest = Math.min(nearest, distanceToSegment(point, path[index]!, path[index + 1]!));
  }
  return nearest;
}

function inEllipse(point: WorldPoint, area: { x: number; y: number; rx: number; ry: number }): boolean {
  const dx = (point.x - area.x) / area.rx;
  const dy = (point.y - area.y) / area.ry;
  return dx * dx + dy * dy <= 1;
}

function terrainAt(point: WorldPoint, col: number, row: number): Pick<GridTile, "terrain" | "elevation" | "walkable" | "buildable"> {
  const noise = hash(col, row);
  if (distanceToPath(point, WATER_PATH) < 38) {
    return { terrain: "water", elevation: -1, walkable: false, buildable: false };
  }

  const cliff = inEllipse(point, { x: 1655, y: 1450, rx: 220, ry: 155 });
  if (cliff) {
    return { terrain: "cliff", elevation: 3, walkable: false, buildable: false };
  }

  if (FORESTS.some((area) => inEllipse(point, area))) {
    return { terrain: "forest", elevation: 1, walkable: true, buildable: false };
  }

  if (inEllipse(point, { x: 600, y: 1170, rx: 180, ry: 105 }) ||
      inEllipse(point, { x: 1030, y: 1370, rx: 205, ry: 135 })) {
    return { terrain: "oasis", elevation: 0, walkable: true, buildable: true };
  }

  if (inEllipse(point, { x: 1445, y: 1640, rx: 105, ry: 72 })) {
    return { terrain: "stone", elevation: 1, walkable: true, buildable: false };
  }

  if (inEllipse(point, { x: 1290, y: 455, rx: 115, ry: 78 })) {
    return { terrain: "iron", elevation: 1, walkable: true, buildable: false };
  }

  if (inEllipse(point, { x: 660, y: 900, rx: 105, ry: 78 })) {
    return { terrain: "tar", elevation: 0, walkable: true, buildable: false };
  }

  const hillBand = inEllipse(point, { x: 1840, y: 1500, rx: 360, ry: 245 });
  if (hillBand) {
    return { terrain: "hill", elevation: 1 + (noise % 3 === 0 ? 1 : 0), walkable: true, buildable: true };
  }

  return {
    terrain: "sand",
    elevation: noise % 19 === 0 ? 1 : 0,
    walkable: true,
    buildable: true
  };
}

export function createWorldGrid(side = DEFAULT_MAP_SIDE): WorldGrid {
  if (!Number.isSafeInteger(side) || side < 1 || side > 2048) {
    throw new RangeError("Rozmiar mapy musi być liczbą całkowitą z zakresu 1–2048 pól na bok.");
  }
  const tiles: GridTile[] = [];
  for (let row = 0; row < side; row += 1) {
    for (let col = 0; col < side; col += 1) {
      const base = {
        x: (col + 0.5) * TILE_WIDTH,
        y: (row + 0.5) * TILE_HEIGHT
      };
      const terrain = terrainAt(base, col, row);
      tiles.push({
        col, row, ...terrain,
        naturalWalkable: terrain.walkable,
        naturalBuildable: terrain.buildable,
        structureId: null,
        fortificationId: null
      });
    }
  }
  return {
    columns: side,
    rows: side,
    tileWidth: TILE_WIDTH,
    tileHeight: TILE_HEIGHT,
    heightStep: HEIGHT_STEP,
    tiles
  };
}

export function tileAt(grid: WorldGrid, col: number, row: number): GridTile | null {
  if (col < 0 || row < 0 || col >= grid.columns || row >= grid.rows) return null;
  return grid.tiles[row * grid.columns + col] ?? null;
}

export function worldPositionForCell(grid: WorldGrid, col: number, row: number): WorldPoint | null {
  const tile = tileAt(grid, col, row);
  if (!tile) return null;
  return {
    x: (col + 0.5) * grid.tileWidth,
    y: (row + 0.5) * grid.tileHeight - tile.elevation * grid.heightStep
  };
}

export function worldToCell(grid: WorldGrid, point: WorldPoint): GridTile | null {
  if (point.x < 0 || point.y < 0 || point.x >= grid.columns * grid.tileWidth ||
      point.y >= grid.rows * grid.tileHeight) return null;
  const roughCol = Math.floor(point.x / grid.tileWidth);
  const roughRow = Math.floor(point.y / grid.tileHeight);
  const halfWidth = grid.tileWidth / 2;
  const halfHeight = grid.tileHeight / 2;
  let nearest: GridTile | null = null;
  let nearestDistance = Infinity;

  // Search nearby rows because elevation moves a tile's visible center upward.
  for (let row = roughRow - 2; row <= roughRow + 2; row += 1) {
    for (let col = roughCol - 1; col <= roughCol + 1; col += 1) {
      const tile = tileAt(grid, col, row);
      if (!tile) continue;
      const center = worldPositionForCell(grid, col, row);
      if (!center) continue;
      const dx = Math.abs(center.x - point.x);
      const dy = Math.abs(center.y - point.y);
      if (dx > halfWidth || dy > halfHeight) continue;
      const distance = dx * dx + dy * dy;
      if (distance < nearestDistance ||
          (distance === nearestDistance && tile.elevation > (nearest?.elevation ?? -Infinity))) {
        nearest = tile;
        nearestDistance = distance;
      }
    }
  }
  return nearest;
}
export function isWalkableAtWorld(grid: WorldGrid, point: WorldPoint): boolean {
  return worldToCell(grid, point)?.walkable ?? false;
}

export function isBuildableAtWorld(grid: WorldGrid, point: WorldPoint): boolean {
  return worldToCell(grid, point)?.buildable ?? false;
}

function nearestWalkable(grid: WorldGrid, origin: GridTile, radius: number): GridTile | null {
  for (let distance = 0; distance <= radius; distance += 1) {
    let candidate: GridTile | null = null;
    let candidateDistance = Infinity;
    for (let row = origin.row - distance; row <= origin.row + distance; row += 1) {
      for (let col = origin.col - distance; col <= origin.col + distance; col += 1) {
        if (Math.abs(col - origin.col) + Math.abs(row - origin.row) !== distance) continue;
        const tile = tileAt(grid, col, row);
        if (!tile?.walkable) continue;
        const score = Math.hypot(col - origin.col, row - origin.row);
        if (score < candidateDistance) {
          candidate = tile;
          candidateDistance = score;
        }
      }
    }
    if (candidate) return candidate;
  }
  return null;
}

interface PathHeapNode {
  index: number;
  score: number;
  cost: number;
  sequence: number;
}

class PathMinHeap {
  private nodes: PathHeapNode[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: PathHeapNode): void {
    this.nodes.push(node);
    let index = this.nodes.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.nodes[parent]!.score <= node.score) break;
      this.nodes[index] = this.nodes[parent]!;
      index = parent;
    }
    this.nodes[index] = node;
  }

  pop(): PathHeapNode | undefined {
    if (this.nodes.length === 0) return undefined;
    const first = this.nodes[0]!;
    const last = this.nodes.pop()!;
    if (this.nodes.length === 0) return first;

    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= this.nodes.length) break;
      const child = right < this.nodes.length &&
        this.nodes[right]!.score < this.nodes[left]!.score ? right : left;
      if (this.nodes[child]!.score >= last.score) break;
      this.nodes[index] = this.nodes[child]!;
      index = child;
    }
    this.nodes[index] = last;
    return first;
  }
}

function terrainMovementCost(tile: GridTile): number {
  switch (tile.terrain) {
    case "forest": return 1.35;
    case "hill": return 1.18;
    case "stone":
    case "iron":
    case "tar": return 1.08;
    default: return 1;
  }
}

function octileDistance(col: number, row: number, targetCol: number, targetRow: number): number {
  const dx = Math.abs(targetCol - col);
  const dy = Math.abs(targetRow - row);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

/** A* route on the shared Stronghold grid. Buildings, walls, water and cliffs are hard blockers. */
export function findGridPath(grid: WorldGrid, start: WorldPoint, destination: WorldPoint, maxVisited = Infinity): WorldPoint[] | null {
  const startTile = worldToCell(grid, start);
  const targetTile = worldToCell(grid, destination);
  if (!startTile || !targetTile) return null;

  const startPassable = startTile.walkable ? startTile : nearestWalkable(grid, startTile, 3);
  const targetPassable = targetTile.walkable ? targetTile : nearestWalkable(grid, targetTile, 5);
  if (!startPassable || !targetPassable) return null;

  const total = grid.columns * grid.rows;
  const startIndex = startPassable.row * grid.columns + startPassable.col;
  const targetIndex = targetPassable.row * grid.columns + targetPassable.col;
  if (startIndex === targetIndex) return [];

  const previous = new Int32Array(total);
  previous.fill(-2);
  previous[startIndex] = -1;
  const costs = new Float64Array(total);
  costs.fill(Infinity);
  costs[startIndex] = 0;
  const closed = new Uint8Array(total);
  const open = new PathMinHeap();
  let sequence = 0;
  open.push({
    index: startIndex,
    cost: 0,
    score: octileDistance(startPassable.col, startPassable.row, targetPassable.col, targetPassable.row),
    sequence: sequence++
  });

  const directions = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1]
  ];

  let visited = 0;
  while (open.size > 0) {
    const currentEntry = open.pop();
    if (!currentEntry) break;
    const currentIndex = currentEntry.index;
    if (closed[currentIndex] || currentEntry.cost > costs[currentIndex]!) continue;
    if (currentIndex === targetIndex) break;
    if (++visited > maxVisited) return null;
    closed[currentIndex] = 1;

    const current = grid.tiles[currentIndex]!;
    for (const [dc, dr] of directions) {
      const col = current.col + dc!;
      const row = current.row + dr!;
      const next = tileAt(grid, col, row);
      if (!next?.walkable) continue;
      const nextIndex = row * grid.columns + col;
      if (closed[nextIndex]) continue;
      if (dc !== 0 && dr !== 0) {
        const sideA = tileAt(grid, current.col + dc!, current.row);
        const sideB = tileAt(grid, current.col, current.row + dr!);
        if (!sideA?.walkable || !sideB?.walkable) continue;
      }

      const diagonal = dc !== 0 && dr !== 0;
      const slopeCost = Math.abs(next.elevation - current.elevation) * 0.12;
      const nextCost = costs[currentIndex]! +
        (diagonal ? Math.SQRT2 : 1) * terrainMovementCost(next) + slopeCost;
      if (nextCost >= costs[nextIndex]!) continue;

      costs[nextIndex] = nextCost;
      previous[nextIndex] = currentIndex;
      open.push({
        index: nextIndex,
        cost: nextCost,
        score: nextCost + octileDistance(col, row, targetPassable.col, targetPassable.row),
        sequence: sequence++
      });
    }
  }

  if (previous[targetIndex] === -2) return null;
  const reversed: WorldPoint[] = [];
  let cursor = targetIndex;
  while (cursor !== startIndex) {
    const tile = grid.tiles[cursor]!;
    const position = worldPositionForCell(grid, tile.col, tile.row);
    if (position) reversed.push(position);
    cursor = previous[cursor]!;
    if (cursor < 0) return null;
  }
  reversed.reverse();
  return reversed;
}

/**
 * 2.5D dimetric projection shared by drawing, camera navigation and pointer input.
 * The simulation grid remains square and north-up in world coordinates; only its
 * presentation is projected. The matrix keeps both grid axes equally long while
 * compressing the depth axis, producing a readable medieval-map diamond.
 */
export const ISO_PROJECTION = Object.freeze({
  rotation: Math.PI / 4,
  skew: -Math.atan(1 / 3),
  baseScale: Math.sqrt(5 / 8),
  xAxis: Math.SQRT1_2,
  yAxis: Math.SQRT1_2 / 2
});

/** Convert world coordinates to canvas-local screen coordinates for the 2.5D camera. */
export function worldToViewport(point: WorldPoint, camera: MapCameraTransform): WorldPoint {
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const dx = point.x - camera.pivot.x;
  const dy = point.y - camera.pivot.y;
  return {
    x: camera.position.x + (dx - dy) * ISO_PROJECTION.xAxis * zoom,
    y: camera.position.y + (dx + dy) * ISO_PROJECTION.yAxis * zoom
  };
}

/** Inverse projection; keeps selection, building placement and orders on the original square grid. */
export function viewportToWorld(point: WorldPoint, camera: MapCameraTransform): WorldPoint {
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const screenX = (point.x - camera.position.x) / zoom;
  const screenY = (point.y - camera.position.y) / zoom;
  const dx = (screenX + 2 * screenY) * Math.SQRT1_2;
  const dy = (-screenX + 2 * screenY) * Math.SQRT1_2;
  return {
    x: camera.pivot.x + dx,
    y: camera.pivot.y + dy
  };
}

/**
 * Inverse camera projection with render-only terrain-height compensation.
 * Normal mode removes the pure screen-up lift; flattened mode removes the
 * temporary map-y render offset. The returned point is always in the original
 * simulation coordinate system used by placement, selection and pathfinding.
 */
export function viewportToWorldOnTerrain(
  point: WorldPoint,
  camera: MapCameraTransform,
  grid: WorldGrid,
  flattened = false
): WorldPoint {
  const projected = viewportToWorld(point, camera);
  const tile = worldToCell(grid, projected);
  const rise = Math.max(0, tile?.elevation ?? 0) * grid.heightStep;
  if (flattened) return { x: projected.x, y: projected.y - rise };
  const correction = Math.SQRT2 * rise;
  return { x: projected.x + correction, y: projected.y + correction };
}

export function isWorldPointInViewport(
  point: WorldPoint,
  camera: MapCameraTransform,
  viewport: { width: number; height: number }
): boolean {
  const screen = worldToViewport(point, camera);
  return screen.x >= 0 && screen.y >= 0 && screen.x <= viewport.width && screen.y <= viewport.height;
}