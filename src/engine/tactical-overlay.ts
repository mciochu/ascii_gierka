import { worldPositionForCell, type WorldGrid } from "./grid.ts";

export interface TacticalOverlayEntity {
  fortificationKind?: string;
  gridCol?: number;
  gridRow?: number;
}

export interface TacticalOverlayMark {
  x: number;
  y: number;
  glyph: string;
  color: string;
  size: number;
  alpha: number;
}

/** Build a quiet blueprint layer for walls and single-cell gaps in straight wall runs. */
export function buildTacticalOverlay(
  grid: WorldGrid,
  entities: readonly TacticalOverlayEntity[]
): TacticalOverlayMark[] {
  const fortifications = new Map<string, TacticalOverlayEntity>();
  for (const entity of entities) {
    if (entity.fortificationKind === undefined || entity.gridCol === undefined || entity.gridRow === undefined) continue;
    fortifications.set(`${entity.gridCol},${entity.gridRow}`, entity);
  }

  const marks: TacticalOverlayMark[] = [];
  const center = (col: number, row: number) => worldPositionForCell(grid, col, row);
  const key = (col: number, row: number) => `${col},${row}`;
  const barrierKeys = new Set([...fortifications.entries()]
    .filter(([, entity]) => entity.fortificationKind?.startsWith("wall-") || entity.fortificationKind?.startsWith("gate-"))
    .map(([cell]) => cell));
  for (const [cell, entity] of fortifications) {
    const [col, row] = cell.split(",").map(Number);
    const point = center(col!, row!);
    if (!point) continue;
    const kind = entity.fortificationKind;
    marks.push({
      x: point.x,
      y: point.y,
      glyph: kind === "wall-high" ? "#" : kind === "wall-low" ? "=" :
        kind === "gate-small" ? "║" : kind === "gate-large" ? "╬" :
          kind === "moat-plan" ? "░" : kind === "bridge" ? "╪" : "~",
      color: kind === "moat" ? "#42c8df" : kind === "moat-plan" ? "#168ea2" :
        kind === "bridge" ? "#d2ae72" : kind?.startsWith("gate-") ? "#ffe08a" : "#7be2b3",
      size: kind === "wall-high" || kind === "gate-large" ? 20 : 17,
      alpha: 0.98
    });
  }

  for (const tile of grid.tiles) {
    const cellKey = key(tile.col, tile.row);
    if (fortifications.has(cellKey) || !tile.walkable) continue;
    const horizontalGap = barrierKeys.has(key(tile.col - 1, tile.row)) &&
      barrierKeys.has(key(tile.col + 1, tile.row));
    const verticalGap = barrierKeys.has(key(tile.col, tile.row - 1)) &&
      barrierKeys.has(key(tile.col, tile.row + 1));
    if (!horizontalGap && !verticalGap) continue;
    const point = center(tile.col, tile.row);
    if (!point) continue;
    marks.push({ x: point.x, y: point.y, glyph: "!", color: "#ff5148", size: 19, alpha: 1 });
  }
  return marks;
}
