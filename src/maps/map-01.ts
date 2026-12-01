import { MAP_ONE_PACKED } from "./map-01-data.ts";
import { TILE_WIDTH, TILE_HEIGHT, type TerrainKind, type WorldGrid, type GridTile } from "../engine/grid.ts";

import { MAP_ONE } from "./map-01-layout.ts";
export { MAP_ONE } from "./map-01-layout.ts";

const TERRAIN_CODES: readonly TerrainKind[] = ["sand","oasis","forest","water","hill","cliff","stone","iron","tar","rock","gravel","scrub","thick-scrub","ford","marsh","beach","moat","dunes","pebbles"];
let packed: Uint8Array | undefined;
export async function initializeMapOne(): Promise<void> {
  if (packed) return;
  const compressed = Uint8Array.from(atob(MAP_ONE_PACKED.replace(/\s/g,"")), c=>c.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length !== MAP_ONE.side * MAP_ONE.side ||
      bytes.some(byte => (byte & 31) >= TERRAIN_CODES.length)) {
    throw new Error("Invalid imported map 01 terrain");
  }
  packed=bytes;
}

export function createMapOneGrid(): WorldGrid {
  if (!packed) throw new Error("Map 01 terrain has not been initialized");
  const tiles:GridTile[]=[];
  for(let i=0;i<packed.length;i++){
    const byte=packed[i]!,terrain=TERRAIN_CODES[byte&31]!;
    const walkable=!(["water","cliff","rock","moat"] as TerrainKind[]).includes(terrain);
    const buildable=(["sand","oasis","hill","gravel","scrub","thick-scrub","beach","dunes","pebbles"] as TerrainKind[]).includes(terrain);
    tiles.push({col:i%MAP_ONE.side,row:Math.floor(i/MAP_ONE.side),terrain,
      elevation:terrain==="water"||terrain==="moat"?-1:byte>>5,walkable,buildable,
      naturalWalkable:walkable,naturalBuildable:buildable,structureId:null,fortificationId:null});
  }
  return {columns:MAP_ONE.side,rows:MAP_ONE.side,tileWidth:TILE_WIDTH,tileHeight:TILE_HEIGHT,heightStep:3,tiles};
}
