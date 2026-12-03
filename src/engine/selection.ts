import {canGarrisonClass} from "./special-buildings.ts";
import {garrisonCapacity} from "./battle.ts";
import {architecturalGeometry} from "./building-models.ts";
import { worldToViewport, viewportToWorld, worldToCell, type MapCameraTransform, type WorldGrid, type WorldPoint } from "./grid.ts";
import {buildingVisualRadius,buildingVisualHeight,cameraBuildingSurfaces,spatialBuildingGeometry,projectSpatialPoint} from "./building-geometry.ts";
import {depthSortKey,barrierKey,type DepthDescriptor} from "./depth-order.ts";
import type { GameEntity } from "./world.ts";

export type Selectable = Pick<GameEntity,"id"|"kind"|"team"|"health"|"x"|"y"|"footprintCol"|"footprintRow"|"footprintWidth"|"footprintHeight"|"gridCol"|"gridRow"|"garrisonId"|"heightZ"|"platformId"|"structureType"|"visualGarrisonHeight"|"fortificationKind"|"gateOpen"|"crenellated"|"visualGeometry">;

export function unitScreenCenter(entity: WorldPoint & {garrisonId?:string;heightZ?:number;visualGarrisonHeight?:number}, grid: WorldGrid, camera: MapCameraTransform, flattened: boolean): WorldPoint {
  const p = worldToViewport(entity,camera);
  const rise = flattened ? 0 : Math.max(0,worldToCell(grid,entity)?.elevation??0)*grid.heightStep+(entity.heightZ??entity.visualGarrisonHeight??(entity.garrisonId?22:0));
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
    return p.x>=left&&p.x<=right&&p.y>=top&&p.y<=bottom&&!obscuredBySpatialBuilding(e,entities,grid,camera,p);
  });
}

/** Unit hit testing uses the visible glyph centre, not an inverse projection of the ground. */
export function pickVisibleUnit<T extends Selectable>(entities:readonly T[],grid:WorldGrid,camera:MapCameraTransform,flattened:boolean,point:WorldPoint,radius:number,occluders:readonly Selectable[]=entities):T|null {
  let nearest:T|null=null,best=radius;
  for(let i=entities.length-1;i>=0;i--){
    const e=entities[i]!;
    if(e.kind!=="unit"||e.health<=0)continue;
    const p=unitScreenCenter(e,grid,camera,flattened),d=Math.hypot(p.x-point.x,p.y-point.y);
    if(d<best&&!obscuredBySpatialBuilding(e,occluders,grid,camera,p)){best=d;nearest=e;}
  }
  return nearest;
}

function platformModel(entity:Selectable){return spatialBuildingGeometry(entity.structureType??entity.fortificationKind,entity.footprintWidth,entity.footprintHeight,entity.team==="enemy",!!entity.gateOpen,!!entity.crenellated)!;}
function visualModel(entity:Selectable){
 if(entity.visualGeometry)return entity.visualGeometry;
 const type=entity.structureType??entity.fortificationKind;
 if(!type)return undefined;
 return spatialBuildingGeometry(type,entity.footprintWidth,entity.footprintHeight,entity.team==="enemy",!!entity.gateOpen,!!entity.crenellated)??architecturalGeometry(type,entity.footprintWidth??1,entity.footprintHeight??1,!!entity.gateOpen,!!entity.crenellated);
}
function baseRise(entity:Selectable,grid:WorldGrid){return Math.max(0,worldToCell(grid,entity)?.elevation??0)*grid.heightStep;}
function isSpatialBuilding(e:Selectable){return e.kind==="building"&&e.health>0&&!!spatialBuildingGeometry(e.structureType??e.fortificationKind,e.footprintWidth,e.footprintHeight);}
function insidePolygon(p:WorldPoint,polygon:WorldPoint[]):boolean{
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i]!,b=polygon[j]!;
  if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }
 return inside;
}
function spatialSurfaceHit(e:Selectable,grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint){
 const model=visualModel(e),rise=baseRise(e,grid);if(!model)return undefined;
 // A cheap screen-space bound keeps selection from projecting every face of every remote building.
 const center=projectSpatialPoint({x:e.x,y:e.y,z:rise},camera),half=buildingVisualRadius(model)*camera.zoom;
 const maxZ=buildingVisualHeight(model)*camera.zoom;
 if(Math.abs(p.x-center.x)>half||p.y<center.y-half-maxZ||p.y>center.y+half)return undefined;
 const surfaces=cameraBuildingSurfaces(model,!!camera.flat,camera.quarter);
 for(const face of [...surfaces.filter(s=>!s.foreground),...surfaces.filter(s=>s.foreground)].reverse()){
  if(face.kind==="foundation"||face.kind==="detail")continue;
  if(insidePolygon(p,face.vertices.map(v=>projectSpatialPoint({x:e.x+v.x,y:e.y+v.y,z:rise+v.z},camera))))return face;
 }
 return undefined;
}
/** Pick the foremost actual opaque surface, not the keep's ground rectangle. */
export function pickPlatformSurface<T extends Selectable>(entities:readonly T[],grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint):T|null{
 const keeps=entities.filter(isSpatialBuilding).sort((a,b)=>barrierKey(b,camera.quarter)-barrierKey(a,camera.quarter));
 return keeps.find(e=>spatialSurfaceHit(e,grid,camera,p))??null;
}
/** A click on a roof maps back to its physical XY position at that level. */
export function platformPointAt(e:Selectable,grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint):WorldPoint|undefined{
 if(!isSpatialBuilding(e))return undefined;
 const model=platformModel(e),face=spatialSurfaceHit(e,grid,camera,p);
 if(face?.kind!=="roof"||!face.vertices.every(v=>Math.abs(v.z-model.height)<.2))return undefined;
 return viewportToWorld({x:p.x,y:p.y+(camera.flat?0:(baseRise(e,grid)+model.height)*camera.zoom)},camera);
}
function obscuredBySpatialBuilding(e:Selectable,entities:readonly Selectable[],grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint):boolean{
 for(const b of entities){
  if(b.kind!=="building"||b.health<=0)continue;
  const face=spatialSurfaceHit(b,grid,camera,p);if(!face)continue;
  const model=visualModel(b)!;const barrier:DepthDescriptor={x:b.x,y:b.y,z:baseRise(b,grid),id:b.id,width:model.width,depth:model.depth,height:model.height,walkableFloor:model.walkableFloor,barrier:"body"};
  const key=depthSortKey({x:e.x,y:e.y,z:baseRise(e,grid)+(e.heightZ??0),platformZ:e.heightZ,platformId:e.platformId},[barrier],!!camera.flat,camera.quarter);
  if(key<barrierKey(barrier,camera.quarter)+(face.foreground?.25:0))return true;
 }
 return false;
}

/** A soldier already on a spatial roof must still be able to target it.
 * Ordinary crown garrisons retain their original entry/transfer behavior. */
export function canTargetPlatform(units:readonly GameEntity[],building:GameEntity):boolean{
 const roof=!!spatialBuildingGeometry(building.structureType??building.fortificationKind,building.footprintWidth,building.footprintHeight)?.platforms.length;
 return garrisonCapacity(building)>0&&units.some(u=>canGarrisonClass(u.unitClass)&&u.unitClass!=="dogs"&&(u.garrisonId!==building.id||roof&&u.platformId===building.id+":roof"));
}
/** Same camera surfaces as the renderer, for every architectural model. */
export function pickArchitecturalSurface<T extends Selectable>(entities:readonly T[],grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint):T|null{
 const candidates=entities.filter(e=>e.kind==="building"&&e.health>0).sort((a,b)=>barrierKey(b,camera.quarter)-barrierKey(a,camera.quarter));
 return candidates.find(e=>spatialSurfaceHit(e,grid,camera,p))??null;
}
export const pickFortificationSurface=pickArchitecturalSurface;

/** Resolve a roof command before generic ground hit-testing and generous
 * soldier pick radii. Project the cursor onto the actual walkable roof plane.
 * Keep the exact sub-cell position, not the building centre or nearest glyph. */
export function roofOrderAt<T extends Selectable>(buildings:readonly T[],units:readonly GameEntity[],grid:WorldGrid,camera:MapCameraTransform,p:WorldPoint):{building:T;point:WorldPoint}|undefined{
 if(!units.length)return;
 const building=pickArchitecturalSurface(buildings,grid,camera,p);
 if(!building||building.team!=="player")return;
 const point=platformPointAt(building,grid,camera,p);if(!point)return;
 const spec=platformModel(building).platforms[0];if(!spec)return;
 const col=Math.floor(point.x/grid.tileWidth),row=Math.floor(point.y/grid.tileHeight);
 if(!spec.cells.some(c=>Math.floor((building.x+c.x)/grid.tileWidth)===col&&Math.floor((building.y+c.y)/grid.tileHeight)===row))return;
 if(!units.some(u=>u.health>0&&canGarrisonClass(u.unitClass)&&u.unitClass!=="dogs"))return;
 return {building,point};
}

/** Compatibility names for existing callers; all use the same surface picker. */
export const pickKeepSurface=pickPlatformSurface;
export const keepRoofPoint=platformPointAt;
