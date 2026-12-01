import { worldToViewport, worldToCell, type MapCameraTransform, type WorldGrid, type WorldPoint } from "./grid.ts";
import type { GameEntity } from "./world.ts";

export type Selectable = Pick<GameEntity,"id"|"kind"|"team"|"health"|"x"|"y"|"footprintCol"|"footprintRow"|"footprintWidth"|"footprintHeight"|"gridCol"|"gridRow"|"garrisonId">;

export function unitScreenCenter(entity: WorldPoint & {garrisonId?:string}, grid: WorldGrid, camera: MapCameraTransform, flattened: boolean): WorldPoint {
  const p = worldToViewport(entity,camera);
  const rise = flattened ? 0 : Math.max(0,worldToCell(grid,entity)?.elevation??0)*grid.heightStep+(entity.garrisonId?22:0);
  return camera.flat?p:{x:p.x,y:p.y-(rise+5)*camera.zoom};
}

export function selectionFootprint(entity: Selectable, grid: WorldGrid): {left:number;top:number;right:number;bottom:number} {
  const col=entity.footprintCol??entity.gridCol??Math.floor(entity.x/grid.tileWidth);
  const row=entity.footprintRow??entity.gridRow??Math.floor(entity.y/grid.tileHeight);
  return {left:col*grid.tileWidth,top:row*grid.tileHeight,
    right:(col+(entity.footprintWidth??1))*grid.tileWidth,
    bottom:(row+(entity.footprintHeight??1))*grid.tileHeight};
}

export function buildingScreenOutline(entity: Selectable,grid:WorldGrid,camera:MapCameraTransform):WorldPoint[] {
  const f=selectionFootprint(entity,grid);
  // Match the existing thin ground footprint exactly, including its half-unit inset.
  return [{x:f.left+.5,y:f.top+.5},{x:f.right-.5,y:f.top+.5},{x:f.right-.5,y:f.bottom-.5},{x:f.left+.5,y:f.bottom-.5}].map(p=>worldToViewport(p,camera));
}

export function unitSelectionRadii(zoom:number):{rx:number;ry:number} {
  return {rx:Math.max(4.5,12.5*zoom),ry:Math.max(5.5,13.5*zoom)};
}

export function unitsInsideScreenRect<T extends Selectable>(entities:readonly T[],grid:WorldGrid,camera:MapCameraTransform,flattened:boolean,a:WorldPoint,b:WorldPoint):T[] {
  const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
  return entities.filter(e=>{
    if(e.kind!=="unit"||e.team!=="player"||e.health<=0)return false;
    const p=unitScreenCenter(e,grid,camera,flattened);
    return p.x>=left&&p.x<=right&&p.y>=top&&p.y<=bottom;
  });
}

/** Unit hit testing uses the visible glyph centre, not an inverse projection of the ground. */
export function pickVisibleUnit<T extends Selectable>(entities:readonly T[],grid:WorldGrid,camera:MapCameraTransform,flattened:boolean,point:WorldPoint,radius:number):T|null {
  let nearest:T|null=null,best=radius;
  for(let i=entities.length-1;i>=0;i--){
    const e=entities[i]!;
    if(e.kind!=="unit"||e.health<=0)continue;
    const p=unitScreenCenter(e,grid,camera,flattened),d=Math.hypot(p.x-point.x,p.y-point.y);
    if(d<best){best=d;nearest=e;}
  }
  return nearest;
}
