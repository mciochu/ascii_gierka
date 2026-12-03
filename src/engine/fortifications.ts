import {spatialBuildingGeometry} from "./building-geometry.ts";
/** Grid-backed fortress pieces. Costs are centralized here so balancing never leaks into UI code. */
import { tileAt, worldPositionForCell, type WorldGrid } from "./grid.ts";
import type { GameEntity } from "./world.ts";

export type FortificationKind = "wall-high" | "wall-low" | "crenellations" | "gate-small" | "gate-large" | "moat-plan" | "moat" | "bridge" | "drawbridge";
export interface FortificationCost { wood: number; stone: number; gold: number; }
export const FORTIFICATION_COSTS: Record<FortificationKind, FortificationCost> = {
  "wall-high": { wood: 5, stone: 20, gold: 0 },
  "wall-low": { wood: 3, stone: 12, gold: 0 },
  crenellations: { wood: 0, stone: 5, gold: 0 },
  "gate-small": { wood: 10, stone: 12, gold: 0 },
  "gate-large": { wood: 15, stone: 18, gold: 0 },
  "moat-plan": { wood: 0, stone: 0, gold: 0 },
  moat: { wood: 0, stone: 0, gold: 0 },
  bridge: { wood: 25, stone: 0, gold: 0 },
  drawbridge: {wood:20,stone:10,gold:0}
};

export function fortificationBlocks(kind: FortificationKind, gateOpen = false): boolean {
  if (kind === "moat-plan") return false;
  if (kind === "moat") return true;
  if (kind === "bridge") return false;
  if (kind === "drawbridge") return !gateOpen;
  if (kind === "gate-small" || kind === "gate-large") return !gateOpen;
  return true;
}

export function canPlaceFortification(grid: WorldGrid, col: number, row: number, kind?: FortificationKind): boolean {
  const tile = tileAt(grid, col, row);
  if (kind === "bridge" || kind === "drawbridge") return !!tile && tile.terrain === "moat" && !tile.walkable && !tile.structureId;
  return !!tile && tile.walkable && tile.buildable && !tile.structureId && !tile.fortificationId &&
    tile.terrain !== "water" && tile.terrain !== "cliff" && tile.terrain !== "moat";
}

/** Apply a wall/gate/moat while remembering the natural terrain for demolition and loading. */
export function applyFortificationToTile(
  grid: WorldGrid,
  entity: Pick<GameEntity, "fortificationKind" | "gridCol" | "gridRow" | "gateOpen" | "underlyingTerrain" | "underlyingWalkable" | "underlyingBuildable"> & { id?: string }
): boolean {
  if (!entity.fortificationKind || entity.gridCol === undefined || entity.gridRow === undefined) return false;
  const tile = tileAt(grid, entity.gridCol, entity.gridRow);
  if (!tile || tile.structureId || tile.campfireOwner || tile.keepEntranceId) return false;
  const isBridge = entity.fortificationKind === "bridge" || entity.fortificationKind === "drawbridge";
  if (tile.fortificationId && tile.fortificationId !== entity.id && !isBridge) return false;
  if (entity.underlyingTerrain === undefined) entity.underlyingTerrain = tile.terrain;
  if (entity.underlyingWalkable === undefined) entity.underlyingWalkable = tile.walkable;
  if (entity.underlyingBuildable === undefined) entity.underlyingBuildable = tile.buildable;
  tile.walkable = isBridge
    ? !fortificationBlocks(entity.fortificationKind,entity.gateOpen===true)
    : entity.fortificationKind === "moat-plan"
      ? (entity.underlyingWalkable ?? true)
      : !fortificationBlocks(entity.fortificationKind, entity.gateOpen === true);
  tile.buildable = false;
  if (!isBridge) tile.fortificationId = entity.id ?? tile.fortificationId ?? "fortification";
  const model=spatialBuildingGeometry(entity.fortificationKind,1,1);if(model)tile.structureHeight=model.height;
  if (entity.fortificationKind === "moat-plan") tile.terrain = "moat-plan";
  else if (entity.fortificationKind === "moat") tile.terrain = "moat";
  return true;
}

export function setFortificationGate(grid: WorldGrid, entity: GameEntity, open: boolean): boolean {
  if (entity.fortificationKind !== "gate-small" && entity.fortificationKind !== "gate-large" && entity.fortificationKind !== "drawbridge") return false;
  const tile = tileAt(grid, entity.gridCol ?? -1, entity.gridRow ?? -1);
  if (!tile) return false;
  entity.gateOpen = open;
  tile.walkable = open && (entity.fortificationKind==="drawbridge" || (entity.underlyingWalkable ?? true));
  tile.buildable = false;
  if (entity.group) {
    for (const child of entity.group.children) {
      if(child.label==="drawbridge-deck")child.alpha=open?0.98:0.25;
      if (child.label === "gate-open-left" || child.label === "gate-open-right") child.alpha = open ? 0.98 : 0;
    }
  }
  return true;
}

export function removeFortificationFromTile(grid: WorldGrid, entity: GameEntity): boolean {
  if (!entity.fortificationKind || entity.gridCol === undefined || entity.gridRow === undefined) return false;
  const tile = tileAt(grid, entity.gridCol, entity.gridRow);
  if (!tile) return false;
  const isBridge = entity.fortificationKind === "bridge" || entity.fortificationKind === "drawbridge";
  if (!isBridge && tile.fortificationId && entity.id && tile.fortificationId !== entity.id) return false;
  if (entity.underlyingTerrain !== undefined) tile.terrain = entity.underlyingTerrain;
  if (entity.underlyingWalkable !== undefined) tile.walkable = entity.underlyingWalkable;
  if (!isBridge) {tile.fortificationId = null;delete tile.structureHeight;}
  if (entity.underlyingBuildable !== undefined) tile.buildable = entity.underlyingBuildable;
  return true;
}

export function fortificationWorldPosition(grid: WorldGrid, col: number, row: number): { x: number; y: number } | null {
  return worldPositionForCell(grid, col, row);
}

export const FORTIFICATION_HEALTH:Record<FortificationKind,number>={"wall-high":360,"wall-low":240,crenellations:300,"gate-small":320,"gate-large":420,"moat-plan":100,moat:200,bridge:240,drawbridge:300};
export function completeMoatState(grid:WorldGrid,entity:GameEntity):boolean{
 if(entity.fortificationKind!=="moat-plan")return false;
 entity.fortificationKind="moat";entity.maxHealth=FORTIFICATION_HEALTH.moat;entity.health=entity.maxHealth;entity.workProgress=0;
 return applyFortificationToTile(grid,entity);
}
