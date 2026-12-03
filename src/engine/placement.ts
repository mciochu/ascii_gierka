import {STOCKPILE_FOOTPRINT,stockpileAisle} from "./storage-layout.ts";
import {activeBuildingLayout,referenceLocalCells} from "./building-reference.ts";
import { KEEP_FOOTPRINT, spatialBuildingGeometry } from "./building-geometry.ts";
import { specialSpec } from "./special-buildings.ts";
import { tileAt, worldPositionForCell, worldToCell, type TerrainKind, type WorldGrid, type WorldPoint } from "./grid.ts";

export interface BuildingFootprint {
  width: number;
  height: number;
  referenceId?: string;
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
  campfire?: WorldPoint;
  footprintLayout?: string;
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
  if(id==="stockpile"||id==="stockpile-module")return {...STOCKPILE_FOOTPRINT};
  const reference=activeBuildingLayout(id);if(reference)return {width:reference.width,height:reference.height};
  return legacyBuildingFootprintForId(id);
}
export function buildingPlacementSpec(id:string):BuildingFootprint {
  if(id==="stockpile"||id==="stockpile-module")return {...STOCKPILE_FOOTPRINT};
  return activeBuildingLayout(id)??legacyBuildingFootprintForId(id);
}
/** Frozen legacy rectangular dimensions, for old fixed-map templates. */
export function legacyBuildingFootprintForId(id:string):BuildingFootprint {
  const spec = specialSpec(id);
  const old:Record<string,number>={"towers":2,"tower-defense":3,"tower-square":4,"tower-round":5,"barracks":4,"engineer-guild":3,"diggers-guild":3,"stables":4,"dog-kennel":2,"oil-cauldron":2,"apothecary":3,"well":2,"water-pot":1};
  const key=id.replace(/^special-/,"").replace(/-\d+$/,"");
  if (spec) return {width:old[key]??spec.width,height:old[key]??spec.height};
  const stem = buildingStem(id);
  if (stem === "keep" || stem === "enemy-keep") return { ...KEEP_FOOTPRINT };
  if (["crenellations","wall-high","wall-low","gate-small","gate-large","moat-plan","moat","bridge","drawbridge"].includes(stem)) return { width: 1, height: 1 };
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
  const mask=size.referenceId?referenceLocalCells(size.referenceId):Array.from({length:width*height},(_,i)=>({x:i%width,y:Math.floor(i/width)}));
  if(!mask.length)return null;
  for(const local of mask){
      const tile = tileAt(grid, col + local.x, row + local.y);
      if (!tile || !tile.walkable || tile.structureId || tile.fortificationId || tile.campfireOwner || tile.keepEntranceId) return null;
      if (requireBuildable && !tile.buildable && (!allowedTerrain || tile.terrain !== allowedTerrain)) return null;
      const position = worldPositionForCell(grid, tile.col, tile.row);
      if (!position) return null;
      cells.push({ col: tile.col, row: tile.row });
      centerX += position.x;
      centerY += position.y;
  }

  return {
    col, row, width, height, cells,referenceId:size.referenceId,
    center: size.referenceId?{x:(col+width/2)*grid.tileWidth,y:(row+height/2)*grid.tileHeight}:{ x: centerX / cells.length, y: centerY / cells.length }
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
  return makePlacement(grid, col, row, { width, height, referenceId:size.referenceId }, allowedTerrain, true);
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
    if (!tile || !tile.walkable || tile.structureId || tile.fortificationId || tile.campfireOwner || tile.keepEntranceId) return false;
  }
  const model=spatialBuildingGeometry(entity.structureType??entity.type,placement.width,placement.height);
  const mask=placement.referenceId?new Map(referenceLocalCells(placement.referenceId).map(c=>[`${c.x},${c.y}`,c.blocked])):undefined;
  for (const cell of placement.cells) {
    const tile = tileAt(grid, cell.col, cell.row)!;
    tile.naturalWalkable ??= tile.walkable;
    tile.naturalBuildable ??= tile.buildable;
    tile.structureId = entity.id;
    if(model)tile.structureHeight=model.height;
    const storage=entity.structureType??entity.type;
    const stockpile=storage==="stockpile"||storage==="stockpile-module";
    const x=cell.col-placement.col,y=cell.row-placement.row;
    // Permanent four storage bays, walkable cross-shaped floor, no unit blockers.
    const aisle=stockpile&&stockpileAisle(placement.width,placement.height,x,y);
    tile.walkable = aisle || entity.passable === true || (mask!==undefined&&mask.get(`${cell.col-placement.col},${cell.row-placement.row}`)===false);
    tile.buildable = false;
  }
  entity.footprintLayout=placement.referenceId;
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
  let released = releaseKeepCampfire(grid,entity);
  const mask=entity.footprintLayout?referenceLocalCells(entity.footprintLayout):Array.from({length:entity.footprintWidth*entity.footprintHeight},(_,i)=>({x:i%entity.footprintWidth!,y:Math.floor(i/entity.footprintWidth!)}));
  for(const c of mask){
      const tile = tileAt(grid, entity.footprintCol+c.x, entity.footprintRow+c.y);
      if (!tile || tile.structureId !== entity.id) continue;
      tile.structureId = null;
    delete tile.structureHeight;
      tile.walkable = tile.naturalWalkable ?? true;
      tile.buildable = tile.naturalBuildable ?? true;
      released = true;
  }
  return released;
}

/** Remove stale structure reservations before rebuilding them from a loaded save. */
export function clearBuildingFootprints(grid: WorldGrid): void {
  for (const tile of grid.tiles) {
    if (!tile.structureId && !tile.campfireOwner && !tile.keepEntranceId) continue;
    delete tile.campfireOwner;delete tile.keepEntranceId;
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
      ? { width: entity.footprintWidth, height: entity.footprintHeight,referenceId:entity.footprintLayout }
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

/** A separate 2x2 courtyard, facing the door on the positive Y wall.
 * Three open grid rows separate it from the keep. */
export const KEEP_CAMPFIRE_GAP=3;
export function keepCampfirePlacement(grid:WorldGrid,keep:Pick<FootprintPlacement,"col"|"row"|"width"|"height">,gap=KEEP_CAMPFIRE_GAP):FootprintPlacement|null{
  if(!Number.isInteger(gap)||gap<1||gap>KEEP_CAMPFIRE_GAP)return null;
  const col=keep.col+Math.floor((keep.width-1)/2),row=keep.row+keep.height+gap;
  const fire=makePlacement(grid,col,row,{width:2,height:2},undefined,true);
  if(!fire)return null;
  for(let dy=1;dy<=gap;dy++)for(let dx=0;dx<2;dx++){
    const t=tileAt(grid,col+dx,row-dy);
    if(!t?.walkable||!t.buildable||t.structureId||t.fortificationId||t.campfireOwner||t.keepEntranceId)return null;
  }
  return fire;
}
export function reserveKeepCampfire(grid:WorldGrid,keep:FootprintEntity,gap=KEEP_CAMPFIRE_GAP):boolean{
  if(keep.footprintCol===undefined||keep.footprintRow===undefined||keep.footprintWidth===undefined||keep.footprintHeight===undefined)return false;
  const f=keepCampfirePlacement(grid,{col:keep.footprintCol,row:keep.footprintRow,width:keep.footprintWidth,height:keep.footprintHeight},gap);
  if(!f)return false;
  for(const c of f.cells){
    const t=tileAt(grid,c.col,c.row)!;
    t.naturalWalkable??=t.walkable;t.naturalBuildable??=t.buildable;
    t.campfireOwner=keep.id;t.walkable=false;t.buildable=false;
  }
  for(let dy=1;dy<=gap;dy++)for(let dx=0;dx<2;dx++){
    const t=tileAt(grid,f.col+dx,f.row-dy)!;
    t.naturalWalkable??=t.walkable;t.naturalBuildable??=t.buildable;
    t.keepEntranceId=keep.id;t.buildable=false;
  }
  keep.campfire={...f.center};return true;
}
export function releaseKeepCampfire(grid:WorldGrid,keep:FootprintEntity):boolean{
  if(!keep.campfire)return false;
  const col=Math.round(keep.campfire.x/grid.tileWidth)-1,row=Math.round(keep.campfire.y/grid.tileHeight)-1;
  let changed=false;
  for(let dy=-KEEP_CAMPFIRE_GAP;dy<2;dy++)for(let dx=0;dx<2;dx++){
    const t=tileAt(grid,col+dx,row+dy);
    if(!t||(t.campfireOwner!==keep.id&&t.keepEntranceId!==keep.id))continue;
    delete t.campfireOwner;delete t.keepEntranceId;
    t.walkable=t.naturalWalkable??true;t.buildable=t.naturalBuildable??true;changed=true;
  }
  delete keep.campfire;return changed;
}
