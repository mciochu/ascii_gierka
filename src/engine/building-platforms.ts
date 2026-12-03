/** Spatial platforms extend the existing fortress/garrison state. The authoritative
 * session owns every route and reservation; rendering never changes logical position. */
import type {GameEntity} from "./world.ts";
import {spatialBuildingGeometry,type Point3D,type BuildingPlatformSpec} from "./building-geometry.ts";
import {TILE_WIDTH,TILE_HEIGHT,worldToCell,worldPositionForCell,tileAt,type WorldPoint,type WorldGrid} from "./grid.ts";
import {advanceUnitRoute,unitMovementBudget,visitSegmentCells,clearMovementOrder,installRoute,routeToExact,repairInvalidPosition} from "./movement.ts";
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
const dist=(a:WorldPoint,b:WorldPoint)=>Math.hypot(a.x-b.x,a.y-b.y);
const key=(p:WorldPoint)=>Math.floor(p.x/TILE_WIDTH)+":"+Math.floor(p.y/TILE_HEIGHT);
function nearest(cells:readonly Point3D[],p:WorldPoint):Point3D|undefined{
  return [...cells].sort((a,b)=>dist(a,p)-dist(b,p)||a.y-b.y||a.x-b.x)[0];
}
function blocked(platform:BuildingPlatform,entities:readonly GameEntity[],except:GameEntity,includeQueuedDestinations=true,includeSwept=true):Set<string>{
  const result=new Set<string>();
  for(const other of entities){
    if(other===except||other.kind!=="unit"||other.health<=0)continue;
    if(other.platformId===platform.id&&other.heightZ===platform.height)result.add(key(other));
    const travel=other.platformTravel;
    if(travel?.buildingId!==platform.buildingId)continue;
    if(travel.destination&&(includeQueuedDestinations||travel.phase!=="waiting"&&!(travel.phase==="roof"&&!travel.route.length)))result.add(key(travel.destination));
    if(includeSwept&&other.platformId===platform.id&&["enter","roof","exit"].includes(travel.phase)){
      let from:WorldPoint=other;
      for(const p of travel.route){
        if(p.z!==platform.height)continue;
        // Reserve the entire swept segment, including diagonal corner cells.
        visitSegmentCells(from,p,TILE_WIDTH,TILE_HEIGHT,(col,row)=>{result.add(col+":"+row);return true;});
        from=p;
      }
    }
  }
  return result;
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
export function spawnOnPlatform(unit:GameEntity,building:GameEntity,entities:readonly GameEntity[]):boolean{
  const platform=buildingPlatform(building);if(!platform)return false;
  const unavailable=blocked(platform,entities,unit);
  const target=nearest(platform.cells.filter(p=>!same(p,platform.landing)&&!unavailable.has(key(p))),building);
  if(!target)return false;
  unit.x=target.x;unit.y=target.y;occupy(unit,platform,building);return true;
}
function freeTargets(platform:BuildingPlatform,entities:readonly GameEntity[],unit:GameEntity){
  const unavailable=blocked(platform,entities,unit);
  return {unavailable,targets:platform.cells.filter(p=>!same(p,platform.landing)&&!unavailable.has(key(p)))};
}
function waitingRoute(grid:WorldGrid,platform:BuildingPlatform,unit:GameEntity,entities:readonly GameEntity[]){
  const tile=worldToCell(grid,platform.approach);if(!tile?.walkable)return null;
  const taken=new Set(entities.filter(e=>e!==unit&&e.health>0&&e.kind==="unit"&&!e.garrisonId).flatMap(e=>{
    return [e,e.platformTravel?.waitingPoint].flatMap(goal=>{const t=goal&&worldToCell(grid,goal);return t?[t.col+":"+t.row]:[];});
  }));
  const candidates:WorldPoint[]=[];
  // Leave the actual gate approach unoccupied while waiting for the door lock.
  for(let radius=1;radius<=9;radius++)for(let dx=-radius;dx<=radius;dx++)for(let dy=0;dy<=radius;dy++){
    if(Math.max(Math.abs(dx),dy)!==radius)continue;
    const c=tile.col+dx,r=tile.row+dy;
    const candidate=tileAt(grid,c,r);
    if(!candidate?.walkable||candidate.keepEntranceId||taken.has(c+":"+r))continue;
    const p=worldPositionForCell(grid,c,r);if(p)candidates.push(p);
  }
  candidates.sort((a,b)=>dist(a,platform.approach)-dist(b,platform.approach)||dist(a,unit)-dist(b,unit));
  for(const point of candidates){const route=routeToExact(grid,unit,point);if(route)return {point,route};}
  return null;
}
export function issuePlatformOrder(grid:WorldGrid,entities:GameEntity[],units:GameEntity[],building:GameEntity,desired?:WorldPoint):number{
  const platform=buildingPlatform(building);if(!platform)return 0;
  let accepted=0;
  for(const unit of units){
    if(unit.team!==building.team||unit.health<=0||!canGarrisonClass(unit.unitClass)||unit.unitClass==="dogs"||unit.platformTravel&&!(unit.platformTravel.phase==="roof"&&unit.platformId===platform.id))continue;
    const {unavailable,targets}=freeTargets(platform,entities,unit);
    if(unit.platformId===platform.id){
      if(!desired)continue;
      // A crossing reservation is temporary, not a reason to redirect a
      // click to an unrelated nearby cell. Keep the requested destination
      // and wait for a safe route, just like ground movement behind a gate.
      const occupiedGoals=blocked(platform,entities,unit,true,false);
      const possible=platform.cells.filter(p=>!same(p,platform.landing)&&!occupiedGoals.has(key(p)));
      const precise:Point3D={...desired,z:platform.height};
      const target=possible.some(p=>key(p)===key(precise))?precise:nearest(possible,desired);
      if(!target)continue;
      const route=platformRoute(platform,unit,target,unavailable)??[];
      resetOrders(unit);unit.platformTravel={buildingId:building.id,phase:"roof",route,destination:target};
      unit.garrisonTargetId=building.id;accepted++;continue;
    }
    if(unit.garrisonId||unit.garrisonTargetId||unit.garrisonExit)continue;
    // Reserve only destination cells while queuing. Each door transfer reserves
    // its actual path when granted the shared entrance lock.
    const candidates=[...targets].sort((a,b)=>desired?dist(a,desired)-dist(b,desired):dist(b,platform.landing)-dist(a,platform.landing));
    const precise=desired&&{...desired,z:platform.height};
    // A ground soldier ordered to a free roof cell must also arrive at the exact clicked point.
    if(precise&&targets.some(p=>key(p)===key(precise)))candidates.unshift(precise);
    // Do not reserve a standing position which disconnects another queued
    // destination. Reserve the full set of queued targets as a connected layout.
    const queued=entities.filter(e=>e!==unit&&e.platformTravel?.buildingId===building.id&&["waiting","gate"].includes(e.platformTravel.phase)).map(e=>e.platformTravel!.destination).filter((p):p is Point3D=>!!p);
    const destination=candidates.find(p=>{
      if(platformRoute(platform,platform.landing,p,unavailable)===null)return false;
      const after=new Set(unavailable);after.add(key(p));
      return queued.every(q=>{const reserved=new Set(after);reserved.delete(key(q));return platformRoute(platform,platform.landing,q,reserved)!==null;});
    });
    if(!destination)continue;
    const waiting=waitingRoute(grid,platform,unit,entities);if(!waiting)continue;
    resetOrders(unit);unit.platformTravel={buildingId:building.id,phase:"waiting",route:[],destination,waitingPoint:waiting.point};
    unit.garrisonTargetId=building.id;installRoute(unit,waiting.route);accepted++;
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
  if(t.phase==="roof"){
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
 * Reserve distinct cells and cancel all platform orders atomically. */
export function destroyPlatform(grid:WorldGrid,entities:GameEntity[],building:GameEntity):void{
  const affected=entities.filter(u=>u.kind==="unit"&&(u.platformTravel?.buildingId===building.id||u.garrisonId===building.id));
  const affectedIds=new Set(affected.map(u=>u.id));
  const reserved=new Set<string>();
  for(const u of entities){
    if(u.kind!=="unit"||u.health<=0||affectedIds.has(u.id)||u.garrisonId)continue;
    const t=worldToCell(grid,u);if(t)reserved.add(t.col+":"+t.row);
  }
  for(const u of affected){
    resetOrders(u);u.platformTravel=undefined;u.garrisonTargetId=undefined;u.heightZ=undefined;u.platformId=undefined;
    u.garrisonId=undefined;u.garrisonType=undefined;u.holdPosition=false;u.stance="defensive";
    if(!repairInvalidPosition(grid,u,reserved))u.health=0;
  }
}
/** A door reservation is granted only when a roof path exists. Waiting soldiers
 * stand outside the protected entrance corridor. An exit never waits behind an
 * entry that cannot proceed. No ground or crown destination is reused. */
function returnToWaiting(grid:WorldGrid,platform:BuildingPlatform,unit:GameEntity,entities:GameEntity[]):boolean{
 const t=unit.platformTravel;if(!t)return false;
 const waiting=waitingRoute(grid,platform,unit,entities);if(!waiting)return false;
 clearMovementOrder(unit);t.phase="waiting";t.waitingPoint=waiting.point;installRoute(unit,waiting.route);return true;
}
function entryRoofRoute(platform:BuildingPlatform,entities:GameEntity[],unit:GameEntity):Point3D[]|null{
 const destination=unit.platformTravel?.destination;if(!destination)return null;
 const occupied=blocked(platform,entities,unit,false);
 if(occupied.has(key(platform.landing)))return null;
 return platformRoute(platform,platform.landing,destination,occupied);
}
export function advancePlatforms(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void{
  if(!entities.some(e=>e.platformTravel&&e.health>0))return;
  const buildings=new Map(entities.filter(e=>e.kind==="building"&&e.health>0&&platformSpec(e)).map(e=>[e.id,e]));
  const platforms=new Map([...buildings.values()].map(b=>[b.id,buildingPlatform(b)!]));
  for(const unit of entities){
    const travel=unit.platformTravel;if(!travel||unit.health<=0)continue;
    const building=buildings.get(travel.buildingId),platform=platforms.get(travel.buildingId);
    if(!building||!platform){abortApproach(grid,unit);continue;}
    const active=entities.some(e=>e!==unit&&e.health>0&&e.platformTravel?.buildingId===building.id&&["gate","enter","exit"].includes(e.platformTravel.phase));
    const exiting=entities.some(e=>e!==unit&&e.health>0&&e.platformTravel?.buildingId===building.id&&e.platformTravel.phase==="exit-wait");
    if(travel.phase==="waiting"){
      if(!worldToCell(grid,platform.approach)?.walkable){abortApproach(grid,unit);continue;}
      if(unit.moveTarget||unit.movementOrders?.length)continue;
      if(travel.waitingPoint&&!same(unit,travel.waitingPoint)){
        const route=routeToExact(grid,unit,travel.waitingPoint);if(route){installRoute(unit,route);continue;}
        returnToWaiting(grid,platform,unit,entities);continue;
      }
      if(active||exiting||!entryRoofRoute(platform,entities,unit))continue;
      // A closer destination must not seal a corridor before a queued soldier
      // reaches its farther destination. Only grant an entrance if the final
      // standing position leaves every other queued target reachable.
      if(travel.destination){
        const after=blocked(platform,entities,unit,false);after.add(key(travel.destination));
        const seals=entities.some(e=>{const t=e.platformTravel;if(e===unit||!t||t.buildingId!==building.id||t.phase!=="waiting"||!t.destination)return false;
          const reserved=new Set(after);reserved.delete(key(t.destination));return platformRoute(platform,platform.landing,t.destination,reserved)===null;
        });
        if(seals)continue;
      }
      const groundRoute=routeToExact(grid,unit,platform.approach);
      if(!groundRoute){returnToWaiting(grid,platform,unit,entities);continue;}
      installRoute(unit,groundRoute);travel.phase="gate";continue;
    }
    if(travel.phase==="gate"){
      if(!worldToCell(grid,platform.approach)?.walkable){abortApproach(grid,unit);continue;}
      if(exiting&&!entryRoofRoute(platform,entities,unit)){returnToWaiting(grid,platform,unit,entities);continue;}
      if(unit.moveTarget||unit.movementOrders?.length)continue;
      if(dist(unit,platform.approach)>1e-5){
        const route=routeToExact(grid,unit,platform.approach);if(!route){abortApproach(grid,unit);continue;}installRoute(unit,route);continue;
      }
      const roofRoute=entryRoofRoute(platform,entities,unit);
      if(!roofRoute){if(exiting)returnToWaiting(grid,platform,unit,entities);continue;}
      // Atomic doorway transfer. The next snapshot starts at the landing;
      // subsequent ticks walk only across the horizontal roof.
      unit.x=platform.landing.x;unit.y=platform.landing.y;
      unit.platformId=platform.id;unit.garrisonId=building.id;unit.garrisonType=building.structureType;unit.heightZ=platform.height;
      travel.route=roofRoute;travel.phase="roof";onMove?.(unit,building);continue;
    }
    if(travel.phase==="exit-wait"){
      if(active||!worldToCell(grid,platform.approach)?.walkable)continue;
      const roofRoute=platformRoute(platform,unit,platform.landing,blocked(platform,entities,unit,false));
      if(!roofRoute)continue;
      travel.route=roofRoute;travel.phase="exit";
    }
    if(!["roof","exit"].includes(travel.phase))continue;
    const unavailable=blocked(platform,entities,unit,false);
    if(travel.phase==="exit"&&!travel.route.length&&!same(unit,platform.landing)){
      const route=platformRoute(platform,unit,platform.landing,unavailable);if(!route)continue;travel.route=route;
    }
    if(travel.phase==="roof"&&!travel.route.length&&travel.destination&&!same(unit,travel.destination)){
      const route=platformRoute(platform,unit,travel.destination,unavailable);
      if(!route)continue;
      travel.route=route;
    }
    const finished=walkRoof(unit,platform,travel.route,unavailable,delta);
    if(finished){
      if(travel.phase==="exit"){
        const approach=worldToCell(grid,platform.approach);
        if(!approach?.walkable||entities.some(e=>e!==unit&&e.kind==="unit"&&e.health>0&&!e.garrisonId&&worldToCell(grid,e)===approach))continue;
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
        const target=nearest(platform.cells.filter(q=>!same(q,platform.landing)&&!blocked(platform,entities,u).has(key(q))),u);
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
    const reserved=blocked(p,entities,u,false);
    const target=nearest(p.cells.filter(q=>!reserved.has(key(q))&&!same(q,p.landing)),t.phase==="enter"?(t.destination??p.landing):p.landing);
    if(!target){abortApproach(grid,u);continue;}
    u.x=target.x;u.y=target.y;u.heightZ=p.height;
    if(t.phase==="enter")occupy(u,p,b);
    else {u.platformId=p.id;u.garrisonId=b.id;u.garrisonType=b.structureType;t.phase="exit-wait";t.route=[];}
  }
}
