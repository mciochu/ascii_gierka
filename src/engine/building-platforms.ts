/** Spatial platforms extend the existing fortress/garrison state. The authoritative
 * session owns every route; soldiers do not reserve or obstruct walkable cells. */
import type {GameEntity} from "./world.ts";
import {spatialBuildingGeometry,type Point3D,type BuildingPlatformSpec} from "./building-geometry.ts";
import {TILE_WIDTH,TILE_HEIGHT,worldToCell,type WorldPoint,type WorldGrid} from "./grid.ts";
import {advanceUnitRoute,unitMovementBudget,clearMovementOrder,installRoute,routeToExact,repairInvalidPosition,formationDestinations} from "./movement.ts";
import {canGarrisonClass} from "./special-buildings.ts";
import {resetCombatTarget} from "./battle.ts";

export type PlatformTravelPhase = "waiting"|"gate"|"enter"|"roof"|"exit-wait"|"exit";
export interface PlatformTravel {
  buildingId:string;
  phase:PlatformTravelPhase;
  destination?:Point3D;
  waitingPoint?:WorldPoint;
  route:Point3D[];
}
export interface BuildingPlatform {
  id:string;
  buildingId:string;
  owner:GameEntity["team"];
  height:number;
  cells:Point3D[];
  landing:Point3D;
  approach:Point3D;
  gate:Point3D;
}
export function platformSpec(building:Pick<GameEntity,"structureType"|"footprintWidth"|"footprintHeight">):BuildingPlatformSpec|undefined{
  return spatialBuildingGeometry(building.structureType,building.footprintWidth,building.footprintHeight)?.platforms[0];
}
export function buildingPlatform(building:GameEntity):BuildingPlatform|undefined{
  const spec=platformSpec(building);if(!spec||building.health<=0)return;
  const absolute=(p:Point3D):Point3D=>({x:building.x+p.x,y:building.y+p.y,z:p.z});
  return {id:building.id+":"+spec.id,buildingId:building.id,owner:building.team,height:spec.height,cells:spec.cells.map(absolute),landing:absolute(spec.entrance.landing),approach:absolute(spec.entrance.approach),gate:absolute(spec.entrance.gate)};
}
const same=(a:WorldPoint,b:WorldPoint)=>Math.abs(a.x-b.x)<1e-6&&Math.abs(a.y-b.y)<1e-6;
const key=(p:WorldPoint)=>Math.floor(p.x/TILE_WIDTH)+":"+Math.floor(p.y/TILE_HEIGHT);
function nearest(cells:readonly Point3D[],p:WorldPoint):Point3D|undefined{
  return [...cells].sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y)||a.y-b.y||a.x-b.x)[0];
}
/** Small local grid of the elevated surface. Use the same A*, diagonal
 * clearance and route smoothing as ordinary terrain, without touching ground. */
function roofGrid(platform:BuildingPlatform,reserved:ReadonlySet<string>){
  const minCol=Math.min(...platform.cells.map(p=>Math.floor(p.x/TILE_WIDTH)));
  const minRow=Math.min(...platform.cells.map(p=>Math.floor(p.y/TILE_HEIGHT)));
  const columns=Math.max(...platform.cells.map(p=>Math.floor(p.x/TILE_WIDTH)))-minCol+1;
  const rows=Math.max(...platform.cells.map(p=>Math.floor(p.y/TILE_HEIGHT)))-minRow+1;
  const valid=new Set(platform.cells.map(key));
  const grid:WorldGrid={columns,rows,tileWidth:TILE_WIDTH,tileHeight:TILE_HEIGHT,heightStep:0,tiles:Array.from({length:columns*rows},(_,i)=>{
    const col=i%columns,row=Math.floor(i/columns),k=(col+minCol)+":"+(row+minRow);
    return {col,row,terrain:"sand",elevation:0,walkable:valid.has(k)&&!reserved.has(k),buildable:false};
  })};
  const origin={x:minCol*TILE_WIDTH,y:minRow*TILE_HEIGHT};
  return {grid,local:(p:WorldPoint)=>({x:p.x-origin.x,y:p.y-origin.y}),absolute:(p:WorldPoint):Point3D=>({x:p.x+origin.x,y:p.y+origin.y,z:platform.height})};
}
export function platformRoute(platform:BuildingPlatform,from:WorldPoint,to:Point3D,reserved:ReadonlySet<string>):Point3D[]|null{
  if(!platform.cells.length||to.z!==platform.height)return null;
  const surface=roofGrid(platform,reserved);
  const route=routeToExact(surface.grid,surface.local(from),surface.local(to));
  return route?.map(surface.absolute)??null;
}

function resetOrders(unit:GameEntity):void{
  clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;
  unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
  unit.crownRoute=undefined;unit.crownCrossing=undefined;unit.crownDestination=undefined;
  unit.garrisonEntryPoint=undefined;unit.garrisonExit=undefined;
}
function occupy(unit:GameEntity,platform:BuildingPlatform,building:GameEntity):void{
  unit.platformId=platform.id;unit.garrisonId=building.id;unit.garrisonType=building.structureType;
  unit.heightZ=platform.height;unit.garrisonTargetId=undefined;unit.platformTravel=undefined;unit.holdPosition=true;unit.stance="stand-ground";
}
/** Initial spawn only, never used for ordinary entry. */
export function spawnOnPlatform(unit:GameEntity,building:GameEntity,_entities:readonly GameEntity[]):boolean{
  const platform=buildingPlatform(building);if(!platform)return false;
  const target=nearest(platform.cells,building);
  if(!target)return false;
  unit.x=target.x;unit.y=target.y;occupy(unit,platform,building);return true;
}
const NO_UNIT_BLOCKERS:ReadonlySet<string>=new Set<string>();
/** A platform cell can hold any number of soldiers. Only geometry blocks routes. */
export function issuePlatformOrder(grid:WorldGrid,_entities:GameEntity[],units:GameEntity[],building:GameEntity,desired?:WorldPoint):number{
 const platform=buildingPlatform(building);if(!platform)return 0;
 if(desired&&(!Number.isFinite(desired.x)||!Number.isFinite(desired.y)))return 0;
 const precise=desired&&{...desired,z:platform.height};
 const target=precise&&platform.cells.some(p=>key(p)===key(precise))?precise:nearest(platform.cells,desired??building);
 if(!target)return 0;
 const eligible=units.filter(unit=>unit.team===building.team&&unit.health>0&&canGarrisonClass(unit.unitClass)&&unit.unitClass!=="dogs"&&(unit.platformId===platform.id?!!desired:!unit.garrisonId&&!unit.garrisonExit&&(!unit.garrisonTargetId||!!unit.platformTravel)));
 const surface=roofGrid(platform,NO_UNIT_BLOCKERS);
 const localUnits=eligible.map(unit=>({...surface.local(unit),id:unit.id,unit}));
 const assigned=eligible.length>1?formationDestinations(surface.grid,localUnits,surface.local(target)).map(s=>({unit:s.unit.unit,target:surface.absolute(s.point)})):eligible.map(unit=>({unit,target}));
 let accepted=0;
 for(const {unit,target} of assigned){
  if(unit.platformId===platform.id){
   if(!desired)continue;
   const route=platformRoute(platform,unit,target,NO_UNIT_BLOCKERS);if(!route)continue;
   resetOrders(unit);unit.platformTravel={buildingId:building.id,phase:"roof",route,destination:target};unit.garrisonTargetId=building.id;accepted++;continue;
  }
  if(unit.garrisonId||unit.garrisonExit||unit.garrisonTargetId&&!unit.platformTravel)continue;
  if(!worldToCell(grid,platform.approach)?.walkable||!platformRoute(platform,platform.landing,target,NO_UNIT_BLOCKERS))continue;
  const route=routeToExact(grid,unit,platform.approach);if(!route)continue;
  resetOrders(unit);unit.platformTravel={buildingId:building.id,phase:"gate",route:[],destination:target};
  unit.garrisonTargetId=building.id;installRoute(unit,route);accepted++;
 }
 return accepted;
}
export function requestPlatformExit(unit:GameEntity,building:GameEntity):boolean{
  if(!buildingPlatform(building))return false;
  if(unit.platformTravel&&unit.platformTravel.phase!=="roof")return ["exit","exit-wait"].includes(unit.platformTravel.phase);
  if(unit.garrisonId!==building.id)return false;
  resetOrders(unit);unit.platformTravel={buildingId:building.id,phase:"exit-wait",route:[]};unit.garrisonTargetId=building.id;
  return true;
}
function abortApproach(grid:WorldGrid,unit:GameEntity):void{
  unit.platformTravel=undefined;unit.garrisonTargetId=undefined;unit.heightZ=undefined;unit.platformId=undefined;
  unit.garrisonId=undefined;unit.garrisonType=undefined;clearMovementOrder(unit);repairInvalidPosition(grid,unit);
}
export function cancelPlatformOrder(grid:WorldGrid,unit:GameEntity):boolean{
  const t=unit.platformTravel;if(!t)return true;
  if(["waiting","gate"].includes(t.phase)){abortApproach(grid,unit);return true;}
  if(t.phase==="exit-wait"){unit.platformTravel=undefined;unit.garrisonTargetId=undefined;return true;}
  if(t.phase==="roof"||t.phase==="exit"){
    unit.platformTravel=undefined;unit.garrisonTargetId=undefined;return true;
  }
  // When crossing a reserved roof edge, finish it
  // before accepting another command, rather than snapping to another cell.
  return false;
}
function walkRoof(unit:GameEntity,platform:BuildingPlatform,route:Point3D[],reserved:ReadonlySet<string>,delta:number):boolean{
  const surface=roofGrid(platform,reserved);
  // Adapt the persisted platform waypoints to the shared movement integrator.
  // Never set the ground movement order fields while garrisoned.
  const cursor={...surface.local(unit),moveTarget:route[0]&&surface.local(route[0]),movementQueue:route.slice(1).map(surface.local)};
  const result=advanceUnitRoute(surface.grid,cursor,unitMovementBudget(unit,delta));
  const p=surface.absolute(cursor);unit.x=p.x;unit.y=p.y;
  route.splice(0,route.length,...(result!=="blocked"&&cursor.moveTarget?[cursor.moveTarget,...cursor.movementQueue].map(surface.absolute):[]));
  return result==="arrived";
}
/** Preserve the original keep-loss rule: occupants fall back to valid ground.
 * Cancel all platform orders atomically, repairing only invalid terrain positions. */
export function destroyPlatform(grid:WorldGrid,entities:GameEntity[],building:GameEntity):void{
  const affected=entities.filter(u=>u.kind==="unit"&&(u.platformTravel?.buildingId===building.id||u.garrisonId===building.id));
  for(const u of affected){
    resetOrders(u);u.platformTravel=undefined;u.garrisonTargetId=undefined;u.heightZ=undefined;u.platformId=undefined;
    u.garrisonId=undefined;u.garrisonType=undefined;u.holdPosition=false;u.stance="defensive";
    if(!repairInvalidPosition(grid,u))u.health=0;
  }
}
/** Each unit independently crosses the same door. No lock, waiting slot,
 * occupant reservation, capacity check or separation is involved. */
export function advancePlatforms(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void{
 if(!entities.some(e=>e.platformTravel&&e.health>0))return;
 const buildings=new Map(entities.filter(e=>e.kind==="building"&&e.health>0&&platformSpec(e)).map(e=>[e.id,e]));
 const platforms=new Map([...buildings.values()].map(b=>[b.id,buildingPlatform(b)!]));
 for(const unit of entities){
  const travel=unit.platformTravel;if(!travel||unit.health<=0)continue;
  const building=buildings.get(travel.buildingId),platform=platforms.get(travel.buildingId);
  if(!building||!platform){abortApproach(grid,unit);continue;}
  // Existing queued checkpoints are redirected straight to the door on their next tick.
  if(travel.phase==="waiting"){
   clearMovementOrder(unit);travel.phase="gate";delete travel.waitingPoint;
  }
  if(travel.phase==="gate"){
   if(!worldToCell(grid,platform.approach)?.walkable){abortApproach(grid,unit);continue;}
   if(unit.moveTarget||unit.movementOrders?.length)continue;
   if(!same(unit,platform.approach)){
    const route=routeToExact(grid,unit,platform.approach);
    if(!route){abortApproach(grid,unit);continue;}
    installRoute(unit,route);continue;
   }
   const target=travel.destination??nearest(platform.cells,building);
   const route=target&&platformRoute(platform,platform.landing,target,NO_UNIT_BLOCKERS);
   if(!target||!route){abortApproach(grid,unit);continue;}
   unit.x=platform.landing.x;unit.y=platform.landing.y;
   unit.platformId=platform.id;unit.garrisonId=building.id;unit.garrisonType=building.structureType;unit.heightZ=platform.height;
   travel.destination=target;travel.route=route;travel.phase="roof";onMove?.(unit,building);continue;
  }
  if(travel.phase==="exit-wait"){
   if(!worldToCell(grid,platform.approach)?.walkable)continue;
   const route=platformRoute(platform,unit,platform.landing,NO_UNIT_BLOCKERS);if(!route)continue;
   travel.route=route;travel.phase="exit";
  }
  if(!["roof","exit"].includes(travel.phase))continue;
  const destination=travel.phase==="exit"?platform.landing:travel.destination;
  if(!destination){occupy(unit,platform,building);continue;}
  if(!travel.route.length&&!same(unit,destination)){
   const route=platformRoute(platform,unit,destination,NO_UNIT_BLOCKERS);if(!route)continue;travel.route=route;
  }
  const finished=walkRoof(unit,platform,travel.route,NO_UNIT_BLOCKERS,delta);
  if(finished){
   if(travel.phase==="exit"){
    if(!worldToCell(grid,platform.approach)?.walkable)continue;
    unit.x=platform.approach.x;unit.y=platform.approach.y;
    unit.platformTravel=undefined;unit.platformId=undefined;unit.heightZ=undefined;unit.garrisonId=undefined;unit.garrisonType=undefined;unit.garrisonTargetId=undefined;unit.holdPosition=false;
    if(unit.stance==="stand-ground")unit.stance="defensive";
   }else occupy(unit,platform,building);
  }
  onMove?.(unit,building);
 }
}

/** Old v1 checkpoints could contain a soldier halfway up/down visible stairs.
 * Resolve only those obsolete routes, preserving the entity and its orders. */
export function migrateLegacyKeepTravel(grid:WorldGrid,entities:GameEntity[]):void{
  for(const u of entities){
    if(u.kind!=="unit")continue;
    const oldBuilding=entities.find(e=>e.id===(u.garrisonId??u.garrisonTargetId)&&platformSpec(e));
    if(oldBuilding){
      const platform=buildingPlatform(oldBuilding);
      if(u.crownRoute!==undefined)u.crownRoute=undefined;if(u.crownCrossing!==undefined)u.crownCrossing=undefined;if(u.crownDestination!==undefined)u.crownDestination=undefined;if(u.garrisonEntryPoint!==undefined)u.garrisonEntryPoint=undefined;if(u.garrisonExit!==undefined)u.garrisonExit=undefined;
      if(platform&&u.garrisonId===oldBuilding.id&&!u.platformId&&!u.platformTravel){
        const target=nearest(platform.cells,u);
        if(target){u.x=target.x;u.y=target.y;resetOrders(u);occupy(u,platform,oldBuilding);}else abortApproach(grid,u);
      }else if(platform&&!u.garrisonId&&!u.platformTravel){
        u.garrisonTargetId=undefined;clearMovementOrder(u);issuePlatformOrder(grid,entities,[u],oldBuilding);
      }
    }
    const t=u.platformTravel;if(!t||!["enter","exit"].includes(t.phase))continue;
    const b=entities.find(e=>e.id===t.buildingId),p=b&&buildingPlatform(b);
    if(!b||!p)continue;
    if(t.phase==="exit"&&u.heightZ===p.height&&t.route.every(q=>q.z===p.height))continue;
    if(u.heightZ===p.height&&t.phase==="exit"){t.route=t.route.filter(q=>q.z===p.height);continue;}
    if(u.heightZ===p.height&&t.phase==="enter"){t.phase="roof";t.route=t.route.filter(q=>q.z===p.height);continue;}
    const target=nearest(p.cells,t.phase==="enter"?(t.destination??p.landing):p.landing);
    if(!target){abortApproach(grid,u);continue;}
    u.x=target.x;u.y=target.y;u.heightZ=p.height;
    if(t.phase==="enter")occupy(u,p,b);
    else {u.platformId=p.id;u.garrisonId=b.id;u.garrisonType=b.structureType;t.phase="exit-wait";t.route=[];}
  }
}
