import { KEEP_FOOTPRINT, spatialBuildingGeometry } from "./building-geometry.ts";
import { specialSpec } from "./special-buildings.ts";
import { tileAt, worldPositionForCell, worldToCell, type TerrainKind, type WorldGrid, type WorldPoint } from "./grid.ts";

export interface BuildingFootprint {
  width: number;
  height: number;
}

export interface FootprintCell {
  col: number;
  row: number;
}

export interface FootprintPlacement extends BuildingFootprint {
  col: number;
  row: number;
  cells: FootprintCell[];
  center: WorldPoint;
}

export interface FootprintEntity {
  id: string;
  kind?: string;
  type?: string;
  structureType?: string;
  x: number;
  y: number;
  fortificationKind?: string;
  footprintCol?: number;
  footprintRow?: number;
  footprintWidth?: number;
  footprintHeight?: number;
  passable?: boolean;
}

const SMALL: BuildingFootprint = { width: 2, height: 2 };
const MEDIUM: BuildingFootprint = { width: 3, height: 3 };
const LARGE: BuildingFootprint = { width: 4, height: 4 };
const HUGE: BuildingFootprint = { width: 5, height: 5 };

function buildingStem(id: string): string {
  return id.replace(/-\d+$/, "");
}

/** Central Stronghold-style footprints, measured in 25-unit map cells. */
export function buildingFootprintForId(id: string): BuildingFootprint {
  const spec = specialSpec(id);
  if (spec) return {width:spec.width,height:spec.height};
  const stem = buildingStem(id);
  if (stem === "keep" || stem === "enemy-keep") return { ...KEEP_FOOTPRINT };
  if (stem === "cathedral") return { ...HUGE };
  if (stem === "barracks" || stem === "enemy-barracks" || stem === "church" ||
      stem === "stockpile" || stem === "granary" || stem === "armory" || stem === "enemy-stockpile") return { ...LARGE };
  if (stem.endsWith("-module")) return { width: 2, height: 2 };
  if (stem.startsWith("watchtower") || stem.startsWith("bot-watchtower") ||
      stem === "hovel" || stem === "fear-good" || stem === "fear-bad" ||
      stem === "good-things" || stem === "bad-things") return { ...SMALL };
  if (stem === "chapel" || stem === "inn" || stem === "mercenary-camp" ||
      stem === "mill" || stem === "storehouse") return { ...MEDIUM };
  if (stem === "quarry") return { width: 4, height: 3 };
  if (stem === "apple-orchard" || stem === "wheat-farm" || stem === "hop-farm" || stem === "dairy-farm") return { ...LARGE };
  return { ...MEDIUM };
}

/** Resource buildings may occupy their matching deposit cells inside the footprint. */
export function buildingAllowedTerrainForId(id: string): TerrainKind | undefined {
  const stem = buildingStem(id);
  if (stem === "quarry") return "stone";
  if (stem === "iron-mine") return "iron";
  if (stem === "pitch-worker") return "tar";
  return undefined;
}

function makePlacement(
  grid: WorldGrid,
  col: number,
  row: number,
  size: BuildingFootprint,
  allowedTerrain: TerrainKind | undefined,
  requireBuildable: boolean
): FootprintPlacement | null {
  const width = Math.max(1, Math.trunc(size.width));
  const height = Math.max(1, Math.trunc(size.height));
  if (!Number.isFinite(width) || !Number.isFinite(height) ||
      col < 0 || row < 0 || col + width > grid.columns || row + height > grid.rows) return null;

  const cells: FootprintCell[] = [];
  let centerX = 0;
  let centerY = 0;
  for (let dy = 0; dy < height; dy += 1) {
    for (let dx = 0; dx < width; dx += 1) {
      const tile = tileAt(grid, col + dx, row + dy);
      if (!tile || !tile.walkable || tile.structureId || tile.fortificationId) return null;
      if (requireBuildable && !tile.buildable && (!allowedTerrain || tile.terrain !== allowedTerrain)) return null;
      const position = worldPositionForCell(grid, tile.col, tile.row);
      if (!position) return null;
      cells.push({ col: tile.col, row: tile.row });
      centerX += position.x;
      centerY += position.y;
    }
  }

  return {
    col, row, width, height, cells,
    center: { x: centerX / cells.length, y: centerY / cells.length }
  };
}

/** Resolve a click cell as the centre anchor of a rectangular building footprint. */
export function resolveFootprintPlacement(
  grid: WorldGrid,
  centerCol: number,
  centerRow: number,
  size: BuildingFootprint,
  allowedTerrain?: TerrainKind
): FootprintPlacement | null {
  const width = Math.max(1, Math.trunc(size.width));
  const height = Math.max(1, Math.trunc(size.height));
  const col = centerCol - Math.floor((width - 1) / 2);
  const row = centerRow - Math.floor((height - 1) / 2);
  return makePlacement(grid, col, row, { width, height }, allowedTerrain, true);
}

export function restorePlacement(
  grid: WorldGrid,
  col: number,
  row: number,
  size: BuildingFootprint
): FootprintPlacement | null {
  return makePlacement(grid, col, row, size, undefined, false);
}

/** Reserve every cell of a validated footprint; movement and future building tests see it as blocked. */
export function reserveBuildingFootprint(
  grid: WorldGrid,
  entity: FootprintEntity,
  placement: FootprintPlacement
): boolean {
  for (const cell of placement.cells) {
    const tile = tileAt(grid, cell.col, cell.row);
    if (!tile || !tile.walkable || tile.structureId || tile.fortificationId) return false;
  }
  const model=spatialBuildingGeometry(entity.structureType??entity.type,placement.width,placement.height);
  for (const cell of placement.cells) {
    const tile = tileAt(grid, cell.col, cell.row)!;
    tile.naturalWalkable ??= tile.walkable;
    tile.naturalBuildable ??= tile.buildable;
    tile.structureId = entity.id;
    if(model)tile.structureHeight=model.height;
    tile.walkable = entity.passable === true;
    tile.buildable = false;
  }
  entity.footprintCol = placement.col;
  entity.footprintRow = placement.row;
  entity.footprintWidth = placement.width;
  entity.footprintHeight = placement.height;
  return true;
}

/** Release only cells owned by this structure, restoring their original terrain rules. */
export function releaseBuildingFootprint(grid: WorldGrid, entity: FootprintEntity): boolean {
  if (entity.footprintCol === undefined || entity.footprintRow === undefined ||
      entity.footprintWidth === undefined || entity.footprintHeight === undefined) return false;
  let released = false;
  for (let row = entity.footprintRow; row < entity.footprintRow + entity.footprintHeight; row += 1) {
    for (let col = entity.footprintCol; col < entity.footprintCol + entity.footprintWidth; col += 1) {
      const tile = tileAt(grid, col, row);
      if (!tile || tile.structureId !== entity.id) continue;
      tile.structureId = null;
    delete tile.structureHeight;
      tile.walkable = tile.naturalWalkable ?? true;
      tile.buildable = tile.naturalBuildable ?? true;
      released = true;
    }
  }
  return released;
}

/** Remove stale structure reservations before rebuilding them from a loaded save. */
export function clearBuildingFootprints(grid: WorldGrid): void {
  for (const tile of grid.tiles) {
    if (!tile.structureId) continue;
    tile.structureId = null;
    delete tile.structureHeight;
    tile.walkable = tile.naturalWalkable ?? true;
    tile.buildable = tile.naturalBuildable ?? true;
  }
}

/** Rebuild all building reservations after loading both legacy and current save records. */
export function rebuildBuildingFootprints(grid: WorldGrid, entities: FootprintEntity[]): void {
  clearBuildingFootprints(grid);
  for (const entity of entities) {
    if (entity.kind !== "building" || entity.fortificationKind) continue;
    const size = entity.footprintWidth && entity.footprintHeight
      ? { width: entity.footprintWidth, height: entity.footprintHeight }
      : buildingFootprintForId(entity.id);
    let placement: FootprintPlacement | null = null;
    if (entity.footprintCol !== undefined && entity.footprintRow !== undefined) {
      placement = restorePlacement(grid, entity.footprintCol, entity.footprintRow, size);
    }
    if (!placement) {
      const center = worldToCell(grid, entity);
      if (center) {
        const col = center.col - Math.floor((size.width - 1) / 2);
        const row = center.row - Math.floor((size.height - 1) / 2);
        placement = restorePlacement(grid, col, row, size);
      }
    }
    if (placement) reserveBuildingFootprint(grid, entity, placement);
  }
}
