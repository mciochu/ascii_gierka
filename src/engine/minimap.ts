import type { WorldGrid } from "./grid.ts";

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
