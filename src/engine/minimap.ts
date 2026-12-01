import { ISO_PROJECTION, viewportToWorld, type MapCameraTransform, type WorldPoint, type TerrainKind, type WorldGrid } from "./grid.ts";

export interface MinimapTerrainCell {
  terrain: string;
  glyph: string;
}

/** Summarize the static terrain once; moving entities are layered on top by the caller. */
export function buildMinimapTerrain(
  grid: WorldGrid,
  symbols: Readonly<Record<string, string>>,
  size = 25
): MinimapTerrainCell[] {
  const sampleCols = Math.max(1, grid.columns / size);
  const sampleRows = Math.max(1, grid.rows / size);
  const cells: MinimapTerrainCell[] = [];

  for (let miniRow = 0; miniRow < size; miniRow += 1) {
    for (let miniCol = 0; miniCol < size; miniCol += 1) {
      const counts = new Map<string, number>();
      const rowStart = Math.floor(miniRow * sampleRows);
      const rowEnd = Math.min(grid.rows, Math.ceil((miniRow + 1) * sampleRows));
      const colStart = Math.floor(miniCol * sampleCols);
      const colEnd = Math.min(grid.columns, Math.ceil((miniCol + 1) * sampleCols));

      for (let row = rowStart; row < rowEnd; row += 1) {
        for (let col = colStart; col < colEnd; col += 1) {
          const tile = grid.tiles[row * grid.columns + col];
          if (tile) counts.set(tile.terrain, (counts.get(tile.terrain) ?? 0) + 1);
        }
      }

      let terrain = "sand";
      let terrainCount = -1;
      for (const [kind, count] of counts) {
        if (count > terrainCount) {
          terrain = kind;
          terrainCount = count;
        }
      }
      cells.push({ terrain, glyph: symbols[terrain] ?? "·" });
    }
  }
  return cells;
}

// Use exactly the same ground-plane projection as the game camera. No
// fixed cell divisor, sampling grid, or independent minimap axis convention.

export interface MinimapTransform {
  readonly worldWidth: number;
  readonly worldHeight: number;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface MinimapProjectedBounds { left: number; top: number; right: number; bottom: number }

export function createMinimapTransform(grid: Pick<WorldGrid, "columns" | "rows" | "tileWidth" | "tileHeight">, width: number, height: number, padding = 4, focus?: MinimapProjectedBounds): MinimapTransform {
  const worldWidth = grid.columns * grid.tileWidth;
  const worldHeight = grid.rows * grid.tileHeight;
  const bounds = focus ?? { left: -worldHeight * ISO_PROJECTION.xAxis, top: 0, right: worldWidth * ISO_PROJECTION.xAxis, bottom: (worldWidth + worldHeight) * ISO_PROJECTION.yAxis };
  const projectedWidth = Math.max(1, bounds.right - bounds.left);
  const projectedHeight = Math.max(1, bounds.bottom - bounds.top);
  const scale = Math.min(Math.max(1, width - 2 * padding) / projectedWidth, Math.max(1, height - 2 * padding) / projectedHeight);
  return {
    worldWidth, worldHeight, scale,
    x: (width - projectedWidth * scale) / 2 - bounds.left * scale,
    y: (height - projectedHeight * scale) / 2 - bounds.top * scale
  };
}

export function worldToMinimap(point: WorldPoint, transform: MinimapTransform): WorldPoint {
  return {
    x: transform.x + (point.x - point.y) * ISO_PROJECTION.xAxis * transform.scale,
    y: transform.y + (point.x + point.y) * ISO_PROJECTION.yAxis * transform.scale
  };
}

export function minimapToWorld(point: WorldPoint, transform: MinimapTransform): WorldPoint {
  const world = viewportToWorld(point, {
    position: { x: transform.x, y: transform.y }, pivot: { x: 0, y: 0 }, zoom: transform.scale
  });
  return {
    x: Math.max(0, Math.min(transform.worldWidth, world.x)),
    y: Math.max(0, Math.min(transform.worldHeight, world.y))
  };
}

/** The visible rectangle in projected space, including views crossing map edges. */
export function minimapCameraRect(transform: MinimapTransform, camera: MapCameraTransform, width: number, height: number) {
  const topLeft = worldToMinimap(viewportToWorld({ x: 0, y: 0 }, camera), transform);
  const ratio = transform.scale / camera.zoom;
  return { x: topLeft.x, y: topLeft.y, width: width * ratio, height: height * ratio };
}

const TERRAIN_RGB: Readonly<Record<TerrainKind, readonly [number, number, number]>> = {
  sand: [24, 33, 45], oasis: [34, 128, 99], forest: [31, 125, 93],
  water: [0, 150, 199], hill: [154, 128, 84], cliff: [142, 158, 171],
  stone: [190, 202, 211], iron: [217, 93, 43], tar: [106, 44, 145],
  moat: [0, 150, 199], "moat-plan": [0, 85, 110]
};

/** One source pixel per tile preserves narrow rivers and small resource deposits. */
export function minimapTerrainPixels(grid: WorldGrid): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(grid.columns * grid.rows * 4);
  for (const tile of grid.tiles) {
    const color = TERRAIN_RGB[tile.terrain];
    const index = (tile.row * grid.columns + tile.col) * 4;
    pixels[index] = color[0];
    pixels[index + 1] = color[1];
    pixels[index + 2] = color[2];
    pixels[index + 3] = 255;
  }
  return pixels;
}

export interface MinimapFootprint extends WorldPoint {
  footprintCol?: number;
  footprintRow?: number;
  footprintWidth?: number;
  footprintHeight?: number;
  gridCol?: number;
  gridRow?: number;
}
export function minimapFootprint(grid: Pick<WorldGrid, "tileWidth" | "tileHeight">, entity: MinimapFootprint) {
  return {
    x: (entity.footprintCol ?? entity.gridCol ?? Math.floor(entity.x / grid.tileWidth)) * grid.tileWidth,
    y: (entity.footprintRow ?? entity.gridRow ?? Math.floor(entity.y / grid.tileHeight)) * grid.tileHeight,
    width: (entity.footprintWidth ?? 1) * grid.tileWidth,
    height: (entity.footprintHeight ?? 1) * grid.tileHeight
  };
}

/** Fixed regional overview of meaningful terrain and initial settlement.
 * Computed on world creation or explicit mode changes, never during camera movement. */
export function minimapRegion(grid: WorldGrid, buildings: readonly MinimapFootprint[]): MinimapProjectedBounds | undefined {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const include = (x: number, y: number, w: number, h: number): void => {
    left = Math.min(left, (x-y-h)*ISO_PROJECTION.xAxis);
    right = Math.max(right, (x+w-y)*ISO_PROJECTION.xAxis);
    top = Math.min(top, (x+y)*ISO_PROJECTION.yAxis);
    bottom = Math.max(bottom, (x+y+w+h)*ISO_PROJECTION.yAxis);
  };
  for (const tile of grid.tiles) {
    if (tile.terrain !== "sand") include(tile.col*grid.tileWidth, tile.row*grid.tileHeight, grid.tileWidth, grid.tileHeight);
  }
  for (const building of buildings) {
    const footprint = minimapFootprint(grid, building);
    include(footprint.x, footprint.y, footprint.width, footprint.height);
  }
  if (!Number.isFinite(left)) return undefined;
  const margin = Math.max(grid.tileWidth*3, (right-left)*0.1);
  return { left: left-margin, top: top-margin*0.55, right: right+margin, bottom: bottom+margin*0.55 };
}
