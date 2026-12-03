/** Grid-based fire that damages every unit on its tile and can jump to nearby timber or pitch. */
import { tileAt, worldToCell, type WorldGrid } from "./grid.ts";
import type { GameEntity } from "./world.ts";

export interface FireCellState {
  col: number;
  row: number;
  intensity: number;
  damageTimer: number;
  spreadTimer: number;
}

export interface FireCellSave extends FireCellState {}
export interface FireSystemState {
  cells: Map<string, FireCellState>;
  spreadTick: number;
}

export function createFireSystemState(): FireSystemState {
  return { cells: new Map(), spreadTick: 0 };
}

function key(col: number, row: number): string {
  return col + "," + row;
}

function clampIntensity(value: number): number {
  return Math.max(1, Math.min(100, Math.round(value)));
}

export function igniteFire(
  state: FireSystemState,
  col: number,
  row: number,
  intensity = 30
): void {
  const fireKey = key(col, row);
  const existing = state.cells.get(fireKey);
  if (existing) {
    existing.intensity = clampIntensity(existing.intensity + Math.max(1, intensity * 0.45));
    existing.spreadTimer = Math.min(existing.spreadTimer, 0.5);
    return;
  }
  state.cells.set(fireKey, {
    col,
    row,
    intensity: clampIntensity(intensity),
    damageTimer: 0,
    spreadTimer: 0
  });
}

export function serializeFireSystem(state: FireSystemState): FireCellSave[] {
  return [...state.cells.values()].map((cell) => ({ ...cell }));
}

export function restoreFireSystem(state: FireSystemState, grid: WorldGrid, value: unknown): void {
  state.cells.clear();
  state.spreadTick = 0;
  if (!Array.isArray(value)) return;
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object") continue;
    const record = candidate as Partial<FireCellSave>;
    if (!Number.isInteger(record.col) || !Number.isInteger(record.row) ||
        !Number.isFinite(record.intensity) || !Number.isFinite(record.damageTimer) ||
        !Number.isFinite(record.spreadTimer)) continue;
    const tile = tileAt(grid, record.col!, record.row!);
    if (!tile || record.intensity! <= 0) continue;
    state.cells.set(key(record.col!, record.row!), {
      col: record.col!,
      row: record.row!,
      intensity: clampIntensity(record.intensity!),
      damageTimer: Math.max(0, Math.min(1, record.damageTimer!)),
      spreadTimer: Math.max(0, Math.min(1, record.spreadTimer!))
    });
  }
}

export function fireCells(state: FireSystemState): readonly FireCellState[] {
  return [...state.cells.values()];
}

function isFireproofBuilding(entity: GameEntity): boolean {
  const type=entity.structureType;
  return type==="stockpile"||type==="stockpile-module"||type==="keep"||type==="watchtower"||type==="stairs"||type?.startsWith("tower")===true||entity.id.startsWith("special-tower") || entity.id.startsWith("special-stairs") || entity.id === "keep" || entity.id.endsWith("-keep") || entity.id.startsWith("watchtower-") ||
    entity.fortificationKind === "wall-high" || entity.fortificationKind === "wall-low" ||
    entity.fortificationKind === "gate-small" || entity.fortificationKind === "gate-large" || entity.fortificationKind === "drawbridge" ||
    entity.fortificationKind === "moat" || entity.fortificationKind === "moat-plan";
}

export function canCatchFire(entity: GameEntity): boolean {
  return entity.kind === "building" && !isFireproofBuilding(entity);
}

function isCombustibleOnTile(
  grid: WorldGrid,
  entities: readonly GameEntity[],
  col: number,
  row: number
): boolean {
  if (tileAt(grid, col, row)?.terrain === "tar") return true;
  return entities.some((entity) => {
    if (entity.health <= 0 || entity.kind !== "building" || isFireproofBuilding(entity)) return false;
    if(entity.footprintCol!==undefined&&entity.footprintRow!==undefined)return col>=entity.footprintCol&&col<entity.footprintCol+(entity.footprintWidth??1)&&row>=entity.footprintRow&&row<entity.footprintRow+(entity.footprintHeight??1);
    const tile = worldToCell(grid, entity);
    return tile?.col === col && tile.row === row;
  });
}

function stableRoll(col: number, row: number, tick: number, direction: number): number {
  let value = Math.imul(col + 19, 374761393) ^ Math.imul(row + 37, 668265263);
  value ^= Math.imul(tick + 11, 2246822519) ^ Math.imul(direction + 3, 3266489917);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

/** Apply damage once per second and spread over orthogonal tiles with combustible targets. */
export function advanceFireSystem(
  state: FireSystemState,
  grid: WorldGrid,
  entities: readonly GameEntity[],
  deltaSeconds: number
): GameEntity[] {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || state.cells.size === 0) return [];
  const delta = Math.min(deltaSeconds, 0.25);
  const entityTiles = new Map<string, GameEntity[]>();
  for (const entity of entities) {
    if (entity.health <= 0) continue;
    const tile = worldToCell(grid, entity);
    if (!tile) continue;
    if(entity.kind==="building"&&isFireproofBuilding(entity))continue;
    const cols=entity.kind==="building"?(entity.footprintWidth??1):1,rows=entity.kind==="building"?(entity.footprintHeight??1):1;
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
     const cellKey=key((entity.kind==="building"?entity.footprintCol??tile.col:tile.col)+col,(entity.kind==="building"?entity.footprintRow??tile.row:tile.row)+row);
     if(!state.cells.has(cellKey))continue;const occupants=entityTiles.get(cellKey)??[];occupants.push(entity);entityTiles.set(cellKey,occupants);
    }
  }

  const defeated: GameEntity[] = [];
  const damagedBuildings=new Set<string>();
  for (const cell of [...state.cells.values()]) {
    const cellKey = key(cell.col, cell.row);
    const tile = tileAt(grid, cell.col, cell.row);
    if (!tile) {
      state.cells.delete(cellKey);
      continue;
    }

    cell.damageTimer += delta;
    while (cell.damageTimer >= 1) {
      cell.damageTimer -= 1;
      const damage = Math.max(1, Math.ceil(cell.intensity / 30));
      for (const entity of entityTiles.get(cellKey) ?? []) {
        if(entity.kind==="building"){if(damagedBuildings.has(entity.id))continue;damagedBuildings.add(entity.id);}
        entity.health -= damage;
        if (entity.health <= 0) defeated.push(entity);
      }
    }

    cell.spreadTimer += delta;
    while (cell.spreadTimer >= 1) {
      cell.spreadTimer -= 1;
      state.spreadTick += 1;
      const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
      for (let direction = 0; direction < neighbors.length; direction += 1) {
        const [dc, dr] = neighbors[direction]!;
        const col = cell.col + dc;
        const row = cell.row + dr;
        const targetKey = key(col, row);
        if (state.cells.has(targetKey) || !isCombustibleOnTile(grid, entities, col, row)) continue;
        const chance = Math.min(70, Math.floor(cell.intensity * 0.42));
        if (stableRoll(cell.col, cell.row, state.spreadTick, direction) % 100 >= chance) continue;
        igniteFire(state, col, row, Math.max(18, cell.intensity * 0.58));
      }
    }

    const tarFuel = tile.terrain === "tar";
    cell.intensity = Math.max(0, cell.intensity - delta * (tarFuel ? 0.25 : 2));
    if (cell.intensity <= 0) state.cells.delete(cellKey);
  }

  return [...new Set(defeated)];
}
