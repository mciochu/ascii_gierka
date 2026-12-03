import {platformSpec,issuePlatformOrder,requestPlatformExit,destroyPlatform,cancelPlatformOrder} from "./building-platforms.ts";
/** Original fortress work and garrison mechanics shared by both game modes. */
import type {GameEntity} from "./world.ts";
import {worldToCell,tileAt,worldPositionForCell,isDiggableTerrain,type WorldGrid,type WorldPoint} from "./grid.ts";
import {repairInvalidPosition,planMovementRoute,clearMovementOrder,installRoute,routeToAny} from "./movement.ts";
import {distance} from "./unit-ai.ts";
import {specialBuildingType,canGarrisonClass} from "./special-buildings.ts";
import {garrisonCapacity,resetCombatTarget,structureType} from "./battle.ts";
import {canWorkMoat} from "./warfare.ts";
import {removeFortificationFromTile} from "./fortifications.ts";
export function leaveGarrisonCore(grid:WorldGrid,entities:GameEntity[],unit:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  unit.garrisonTargetId=undefined;unit.crownRoute=undefined;unit.crownCrossing=undefined;unit.crownDestination=undefined;
  unit.garrisonEntryPoint=undefined;unit.garrisonExit=undefined;
  if(!unit.garrisonId)return;
  unit.garrisonId=undefined;unit.garrisonType=undefined;unit.holdPosition=false;resetCombatTarget(unit);
  const reserved=new Set(entities.filter(e=>e!==unit&&e.kind==="unit"&&e.health>0&&!e.garrisonId).map(e=>{const t=worldToCell(grid,e);return t?t.col+":"+t.row:"";}));
  repairInvalidPosition(grid,unit,reserved);onMove?.(unit);
}
export function releaseGarrisonCore(grid:WorldGrid,entities:GameEntity[],building:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  if(platformSpec(building)){destroyPlatform(grid,entities,building);return;}
  for(const unit of entities){if(unit.garrisonId===building.id)leaveGarrisonCore(grid,entities,unit,onMove);else if(unit.garrisonTargetId===building.id||unit.crownRoute?.includes(building.id)){cancelCrownTravel(entities,unit);clearMovementOrder(unit);}}
}
export function issueGarrisonCore(grid:WorldGrid,entities:GameEntity[],units:GameEntity[],building:GameEntity,desired?:WorldPoint):string {
  if(platformSpec(building)){const count=issuePlatformOrder(grid,entities,units,building,desired);return count?"Rozkaz platformy: "+count:"Brak wolnej drogi lub miejsca na platformie.";}
  const capacity=garrisonCapacity(building);
  let free=capacity-crownOccupants(entities,building.id).length;
  if(free<=0)return "Załoga jest pełna.";
  const wall=!!building.fortificationKind;
  const team=units[0]?.team,hostile=team!==building.team;
  if(hostile&&!wall)return "Wspinanie jest możliwe tylko na mur wroga.";
  const stair=wall&&!hostile?entities.find(e=>specialBuildingType(structureType(e))==="stairs"&&e.team===team&&e.health>0&&distance(e,building)<=grid.tileWidth*1.1):undefined;
  const ladder=wall?entities.find(e=>["laddermen","siege-tower"].includes(e.unitClass??"")&&e.team===team&&e.health>0&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2):undefined;
  if(wall&&!stair&&!ladder&&!units.some(u=>u.unitClass==="assassins"||u.garrisonId))return "Potrzebujesz schodów przy murze, drabiniarza lub wieży oblężniczej.";
  let assigned=0;
  for(const unit of units){
    if(free<=0)break;
    if((wall&&!stair&&!ladder&&unit.unitClass!=="assassins"&&!unit.garrisonId)||unit.team!==team||!canGarrisonClass(unit.unitClass)||unit.unitClass==="dogs"||unit.garrisonExit||unit.garrisonEntryPoint||unit.garrisonId===building.id||unit.garrisonTargetId===building.id)continue;
    if(unit.garrisonId&&isCrown(building)){const route=crownPath(grid,entities,unit,building);if(route){cancelCrownTravel(entities,unit);clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;unit.crownRoute=route;unit.garrisonTargetId=building.id;free--;assigned++;continue;}}
    if(unit.garrisonId)continue; // do not silently teleport off a wall to try a different path
    const dest=stair??building;
    const route=planMovementRoute(grid,unit,dest);if(!route)continue;
    clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
    unit.garrisonTargetId=building.id;installRoute(unit,route);free--;assigned++;
  }
  return assigned?"Jednostki wchodzą na fortyfikację: "+assigned:"Brak dostępnej drogi lub odpowiednich jednostek.";
}
export function advanceGarrisons(grid:WorldGrid,entities:GameEntity[],onMove?:(unit:GameEntity,building?:GameEntity)=>void,delta=.1):void {
  for(const unit of entities){
    if(unit.platformTravel||!unit.garrisonTargetId||unit.crownRoute?.length||unit.moveTarget||unit.movementOrders?.length)continue;
    const building=entities.find(e=>e.id===unit.garrisonTargetId&&e.health>0);
    // Spatial roofs never use the obsolete central crown slot.
    if(building&&platformSpec(building)){unit.garrisonTargetId=undefined;unit.garrisonEntryPoint=undefined;issuePlatformOrder(grid,entities,[unit],building);continue;}
    const accessible=building&&(!isWall(building)||unit.unitClass==="assassins"||entities.some(e=>e.health>0&&e.team===unit.team&&
      ((building.team===unit.team&&specialBuildingType(structureType(e))==="stairs"&&distance(e,building)<=grid.tileWidth*1.1)||
      (["laddermen","siege-tower"].includes(e.unitClass??"")&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2))));
    if(!building||!accessible||unit.health<=0||!crownFree(entities,unit,building)||
      distance(unit,building)>grid.tileWidth*(Math.max(building.footprintWidth??1,building.footprintHeight??1)/2+2)){
      if(unit.garrisonEntryPoint)repairInvalidPosition(grid,unit);
      unit.garrisonTargetId=undefined;unit.garrisonEntryPoint=undefined;
      continue;
    }
    unit.garrisonEntryPoint??=crownSlot(entities,unit,building);
    if(!unit.garrisonEntryPoint)continue;
    if(walkFortificationStep(unit,unit.garrisonEntryPoint,delta)){
      unit.garrisonId=building.id;unit.garrisonType=structureType(building);unit.garrisonTargetId=undefined;unit.garrisonEntryPoint=undefined;
      unit.stance="stand-ground";unit.holdPosition=true;
    }
    onMove?.(unit,building);
  }
}
function moatApproach(grid:WorldGrid,unit: GameEntity, target: GameEntity): { route: { x: number; y: number }[]; point: { x: number; y: number } } | null {
  if (target.gridCol === undefined || target.gridRow === undefined) return null;
  const candidates: WorldPoint[] = [];
  for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const tile = tileAt(grid, target.gridCol + dc!, target.gridRow + dr!);
    if (!tile?.walkable) continue;
    const point = worldPositionForCell(grid, tile.col, tile.row);
    if (!point) continue;
    candidates.push(point);
  }
  candidates.sort((a, b) => distance(unit,a)-distance(unit,b));
  const route=routeToAny(grid,unit,candidates);
  return route?{route,point:route.at(-1)??{x:unit.x,y:unit.y}}:null;
}

export function assignMoatWorkCore(grid:WorldGrid,entities:GameEntity[],unit: GameEntity, target: GameEntity, mode: "dig" | "fill"): boolean {
  if (unit.kind !== "unit" || !target.fortificationKind) return false;
  if(unit.garrisonId||unit.unitClass==="dogs")return false;
  if (mode === "dig") {
    if (target.fortificationKind !== "moat-plan" ||
        !canWorkMoat(unit.unitClass) || unit.team !== target.team) return false;
  } else if (target.fortificationKind !== "moat" || unit.team === "neutral" ||
      !(canWorkMoat(unit.unitClass) || (unit.team === "enemy" && unit.unitClass === "raiders")) ||
      entities.some((entity) => (entity.fortificationKind === "bridge" || entity.fortificationKind === "drawbridge") &&
        entity.gridCol === target.gridCol && entity.gridRow === target.gridRow)) {
    return false;
  }
  const approach = moatApproach(grid,unit,target);
  if (!approach) return false;
  clearMovementOrder(unit);
  unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
  unit.moatWorkTargetId = target.id;
  unit.moatWorkMode = mode;
  unit.moatWorkPoint=approach.point;
  unit.moatRouteRetry=undefined;
  resetCombatTarget(unit);
  unit.attackMoveTarget = undefined;
  unit.stanceReturnTarget = undefined;
  unit.holdPosition = false;
  installRoute(unit, approach.route);
  return true;
}

export function finishMoatWorkCore(entities:GameEntity[],targetId: string): void {
  for (const unit of entities) {
    if (unit.moatWorkTargetId !== targetId) continue;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moatWorkPoint=undefined;
    unit.moatRouteRetry=undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
  }
}

export function advanceMoatWork(grid:WorldGrid,entities:GameEntity[],deltaSeconds:number,complete:(target:GameEntity)=>boolean,filled:(target:GameEntity)=>void,dug?:(target:GameEntity)=>void):void {
  const working = new Map<string, { target: GameEntity; diggers: number; fillers: number }>();
  for (const unit of entities) {
    if (unit.kind !== "unit" || unit.health<=0 || !unit.moatWorkTargetId || !unit.moatWorkMode) continue;
    const target = entities.find((entity) => entity.id === unit.moatWorkTargetId&&entity.health>0);
    const expectedKind = unit.moatWorkMode === "dig" ? "moat-plan" : "moat";
    if (!target || target.fortificationKind !== expectedKind || target.gridCol === undefined || target.gridRow === undefined) {
      unit.moatWorkTargetId = undefined;
      unit.moatWorkMode = undefined;
      unit.moatWorkPoint=undefined;
      unit.moatRouteRetry=undefined;
      continue;
    }
    if(unit.moveTarget)continue;
    if(!unit.moatWorkPoint||distance(unit,unit.moatWorkPoint)>2||!worldToCell(grid,unit.moatWorkPoint)?.walkable){
      unit.moatRouteRetry=Math.max(0,(unit.moatRouteRetry??0)-deltaSeconds);
      if(unit.moatRouteRetry>0)continue;
      const approach=moatApproach(grid,unit,target);
      if(!approach){unit.moatRouteRetry=1.5;continue;}
      unit.moatWorkPoint=approach.point;installRoute(unit,approach.route);
      if(unit.moveTarget)continue;
    }
    const entry = working.get(target.id) ?? { target, diggers: 0, fillers: 0 };
    if (unit.moatWorkMode === "dig") entry.diggers += 1;
    else entry.fillers += 1;
    working.set(target.id, entry);
  }

  for (const { target, diggers, fillers } of working.values()) {
    const amount = (diggers + fillers) * 22 * deltaSeconds;
    target.workProgress = Math.max(0, Math.min(100, (target.workProgress ?? 0) + amount));
    if (target.fortificationKind === "moat-plan" && target.workProgress >= 100) {
      if (complete(target)) {
        finishMoatWorkCore(entities,target.id);
        dug?.(target);
      }
    } else if (target.fortificationKind === "moat" && target.workProgress >= 100) {
      removeFortificationFromTile(grid, target);
      finishMoatWorkCore(entities,target.id);
      filled(target);
    }
  }
}



/** Crown travel is a separate, bounded graph. Ground pathfinding never treats
 * walls as walkable and every traversed cell must still exist and be unoccupied. */
function isWall(e:GameEntity):boolean{return e.kind==="building"&&e.health>0&&["wall-high","wall-low"].includes(e.fortificationKind??"");}
function isCrown(e:GameEntity):boolean{return e.kind==="building"&&e.health>0&&!platformSpec(e)&&garrisonCapacity(e)>0;}
function bounds(grid:WorldGrid,e:GameEntity){
 const width=e.footprintWidth??1,height=e.footprintHeight??1;
 const col=e.footprintCol??e.gridCol??Math.floor(e.x/grid.tileWidth),row=e.footprintRow??e.gridRow??Math.floor(e.y/grid.tileHeight);
 return {left:col*grid.tileWidth,right:(col+width)*grid.tileWidth,top:row*grid.tileHeight,bottom:(row+height)*grid.tileHeight};
}
/** A portal exists only on a shared edge of two footprints, never at a corner. */
function crownPortal(grid:WorldGrid,a:GameEntity,b:GameEntity):{x:number;y:number}|null{
 const A=bounds(grid,a),B=bounds(grid,b);
 const top=Math.max(A.top,B.top),bottom=Math.min(A.bottom,B.bottom),left=Math.max(A.left,B.left),right=Math.min(A.right,B.right);
 if(top<bottom&&(A.right===B.left||B.right===A.left))return {x:A.right===B.left?A.right:B.right,y:(top+bottom)/2};
 if(left<right&&(A.bottom===B.top||B.bottom===A.top))return {x:(left+right)/2,y:A.bottom===B.top?A.bottom:B.bottom};
 return null;
}
function crownOccupants(entities:GameEntity[],id:string,except?:GameEntity):GameEntity[]{
 return entities.filter(e=>e!==except&&e.kind==="unit"&&e.health>0&&(e.garrisonId===id||e.garrisonTargetId===id||e.crownRoute?.includes(id)));
}
function crownFree(entities:GameEntity[],unit:GameEntity,building:GameEntity):boolean{
 return crownOccupants(entities,building.id,unit).length<garrisonCapacity(building);
}
function crownSlot(entities:GameEntity[],unit:GameEntity,building:GameEntity){
 if(isWall(building))return {x:building.x,y:building.y};
 const occupied=crownOccupants(entities,building.id,unit);
 const capacity=garrisonCapacity(building);
 const columns=Math.ceil(Math.sqrt(capacity)),rows=Math.ceil(capacity/columns);
 return Array.from({length:capacity},(_,i)=>({x:building.x+(i%columns-(columns-1)/2)*8,y:building.y+(Math.floor(i/columns)-(rows-1)/2)*8})).find(p=>!occupied.some(o=>(o.garrisonId===building.id&&distance(o,p)<4)||(o.crownRoute?.[0]===building.id&&o.crownDestination&&distance(o.crownDestination,p)<4)||(o.garrisonTargetId===building.id&&o.garrisonEntryPoint&&distance(o.garrisonEntryPoint,p)<4)));
}
export function crownPath(grid:WorldGrid,entities:GameEntity[],unit:GameEntity,target:GameEntity):string[]|null{
 const start=entities.find(e=>e.id===unit.garrisonId&&isCrown(e));
 if(!start||!isCrown(target)||start.team!==target.team||(!isWall(target)&&target.team!==unit.team))return null;
 const structures=entities.filter(e=>isCrown(e)&&e.team===start.team&&(isWall(e)||e.team===unit.team)),seen=new Set([start.id]),queue:[GameEntity,string[]][]=[[start,[]]];
 for(let i=0;i<queue.length;i++){
  const [node,path]=queue[i]!;
  for(const next of structures)if(!seen.has(next.id)&&crownPortal(grid,node,next)&&crownFree(entities,unit,next)){
   const route=[...path,next.id];if(next===target)return route;
   seen.add(next.id);queue.push([next,route]);
  }
 }
 return null;
}
export function cancelCrownTravel(entities:GameEntity[],unit:GameEntity):void{
 if(unit.crownRoute?.length){const current=entities.find(e=>e.id===unit.garrisonId&&isCrown(e));if(current){const slot=crownSlot(entities,unit,current);if(slot){unit.x=slot.x;unit.y=slot.y;}}}
 unit.crownRoute=undefined;unit.crownCrossing=undefined;unit.crownDestination=undefined;unit.garrisonTargetId=undefined;
 unit.garrisonExit=undefined;unit.garrisonEntryPoint=undefined;
}
export function advanceCrownTravel(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void{
 const byId=new Map(entities.map(e=>[e.id,e]));
 for(const unit of entities){
  if(unit.health<=0||!unit.crownRoute?.length)continue;
  const from=byId.get(unit.garrisonId??""),next=byId.get(unit.crownRoute[0]!);
  if(!from||!isCrown(from)){leaveGarrisonCore(grid,entities,unit,onMove);continue;}
  const portal=next&&isCrown(next)&&from.team===next.team?crownPortal(grid,from,next):null;
  if(!next||!portal||!crownFree(entities,unit,next)){cancelCrownTravel(entities,unit);continue;}
  unit.crownDestination??=crownSlot(entities,unit,next);
  if(!unit.crownDestination){cancelCrownTravel(entities,unit);continue;}
  let budget=(unit.moveSpeed??76)*0.65*Math.max(0,delta);
  for(let leg=0;leg<2;leg++){
   const point=unit.crownCrossing?unit.crownDestination:portal;
   const d=distance(unit,point),step=Math.min(d,budget);
   if(d>1e-8){unit.x+=(point.x-unit.x)*step/d;unit.y+=(point.y-unit.y)*step/d;}
   budget-=step;
   if(d>step+1e-8)break;
   unit.x=point.x;unit.y=point.y;
   if(!unit.crownCrossing){unit.crownCrossing=true;if(budget<=1e-8)break;continue;}
   unit.garrisonId=next.id;unit.garrisonType=structureType(next);unit.crownRoute.shift();unit.crownCrossing=undefined;unit.crownDestination=undefined;
   if(!unit.crownRoute.length){unit.crownRoute=undefined;unit.garrisonTargetId=undefined;}break;
  }
  onMove?.(unit,next);
 }
}

function walkFortificationStep(unit:GameEntity,point:{x:number;y:number},delta:number):boolean {
 const remaining=distance(unit,point),step=(unit.moveSpeed??76)*.65*Math.max(0,delta);
 if(remaining<=step+1e-8){unit.x=point.x;unit.y=point.y;return true;}
 unit.x+=(point.x-unit.x)*step/remaining;unit.y+=(point.y-unit.y)*step/remaining;
 return false;
}

function groundExit(grid:WorldGrid,unit:GameEntity,building:GameEntity) {
 const b=bounds(grid,building),points=[];
 for(let row=b.top/grid.tileHeight-1;row<=b.bottom/grid.tileHeight;row++){
  for(let col=b.left/grid.tileWidth-1;col<=b.right/grid.tileWidth;col++){
   const outsideX=(col+.5)*grid.tileWidth<b.left||(col+.5)*grid.tileWidth>b.right;
   const outsideY=(row+.5)*grid.tileHeight<b.top||(row+.5)*grid.tileHeight>b.bottom;
   if(outsideX===outsideY||!tileAt(grid,col,row)?.walkable)continue;
   const point=worldPositionForCell(grid,col,row);
   if(point)points.push(point);
  }
 }
 return points.sort((a,b)=>distance(unit,a)-distance(unit,b))[0];
}

export function requestGarrisonExit(grid:WorldGrid,entities:GameEntity[],unit:GameEntity):boolean {
 if(unit.platformTravel){
  if(["waiting","gate"].includes(unit.platformTravel.phase))return cancelPlatformOrder(grid,unit);
  if(unit.platformTravel.phase!=="roof")return ["exit","exit-wait"].includes(unit.platformTravel.phase);
 }
 const platformBuilding=unit.platformId&&entities.find(e=>e.id===unit.garrisonId);
 if(platformBuilding)return requestPlatformExit(unit,platformBuilding);
 if(unit.garrisonEntryPoint)return false;
 if(unit.garrisonExit)return true;
 if(!unit.garrisonId){unit.garrisonTargetId=undefined;return true;}
 if(unit.crownRoute?.length)return false;
 const from=entities.find(e=>e.id===unit.garrisonId&&isCrown(e));
 if(!from)return false;
 if(!isWall(from)){
  const point=groundExit(grid,unit,from);
  if(!point)return false;
  unit.garrisonExit={fromId:from.id,point};return true;
 }
 const stairs=entities.filter(e=>e.health>0&&e.team===unit.team&&specialBuildingType(structureType(e))==="stairs"&&worldToCell(grid,e)?.walkable);
 const exits=entities.filter(e=>isWall(e)&&e.team===from.team).flatMap(wall=>{
  const stair=stairs.find(e=>distance(e,wall)<=grid.tileWidth*1.1);
  if(!stair)return [];
  const route=wall===from?[]:crownPath(grid,entities,unit,wall);
  return route?[{wall,stair,route}]:[];
 }).sort((a,b)=>a.route.length-b.route.length||a.wall.id.localeCompare(b.wall.id));
 const exit=exits[0];
 if(exit){
  unit.garrisonExit={fromId:exit.wall.id,point:{x:exit.stair.x,y:exit.stair.y},stairsId:exit.stair.id};
  if(exit.route.length){unit.crownRoute=exit.route;unit.garrisonTargetId=exit.wall.id;}
  return true;
 }
 const climbSupport=unit.unitClass==="assassins"||entities.some(e=>e.health>0&&e.team===unit.team&&!e.siegeBuildRemaining&&
  ["laddermen","siege-tower"].includes(e.unitClass??"")&&distance(e,from)<=grid.tileWidth*2);
 const point=climbSupport&&groundExit(grid,unit,from);
 if(!point)return false;
 unit.garrisonExit={fromId:from.id,point};return true;
}

export function advanceGarrisonExits(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
 for(const unit of entities){
  const exit=unit.garrisonExit;
  if(unit.health<=0||!exit||unit.crownRoute?.length)continue;
  const stairsGone=exit.stairsId&&!entities.some(stair=>stair.id===exit.stairsId&&stair.health>0);
  if(unit.garrisonId!==exit.fromId||stairsGone||!worldToCell(grid,exit.point)?.walkable){
   const from=entities.find(e=>e.id===unit.garrisonId);
   const slot=from&&crownSlot(entities,unit,from);
   if(slot&&!walkFortificationStep(unit,slot,delta)){onMove?.(unit,from);continue;}
   unit.garrisonExit=undefined;clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;
   onMove?.(unit,from);continue;
  }
  if(walkFortificationStep(unit,exit.point,delta)){
   unit.garrisonExit=undefined;unit.garrisonId=undefined;unit.garrisonType=undefined;unit.holdPosition=false;
   if(unit.stance==="stand-ground")unit.stance="defensive";
  }
  onMove?.(unit);
 }
}

export const MINING_SECONDS=12, MINING_DAMAGE=450;
export function isMiningTarget(e:GameEntity):boolean{
 return e.kind==="building"&&e.health>0&&(["wall-high","wall-low","gate-small","gate-large"].includes(e.fortificationKind??"")||structureType(e)==="watchtower"||structureType(e).startsWith("tower"));
}
function canTunnel(grid:WorldGrid,point:WorldPoint):boolean {
 const tile=worldToCell(grid,point);
 return !!tile&&isDiggableTerrain(tile.terrain)&&!tile.fortificationId;
}
function miningApproach(grid:WorldGrid,unit:GameEntity,target:GameEntity){
 const c=target.footprintCol??target.gridCol,r=target.footprintRow??target.gridRow;
 if(c===undefined||r===undefined)return null;
 const width=target.footprintWidth??1,height=target.footprintHeight??1;
 const edges:{col:number;row:number;dc:number;dr:number}[]=[];
 for(let x=c;x<c+width;x++)edges.push({col:x,row:r-1,dc:0,dr:-1},{col:x,row:r+height,dc:0,dr:1});
 for(let y=r;y<r+height;y++)edges.push({col:c-1,row:y,dc:-1,dr:0},{col:c+width,row:y,dc:1,dr:0});
 const corridors=new Map<WorldPoint,WorldPoint[]>();
 for(const {col,row,dc,dr} of edges){
  const cells:WorldPoint[]=[];
  for(let offset=0;offset<3;offset++){
   const point=worldPositionForCell(grid,col+dc*offset,row+dr*offset);
   if(!point||!canTunnel(grid,point))break;
   cells.unshift(point);
   if(worldToCell(grid,point)?.walkable)corridors.set(point,[...cells]);
  }
 }
 const entrances=[...corridors.keys()].sort((a,b)=>distance(unit,a)-distance(unit,b));
 const route=routeToAny(grid,unit,entrances);
 if(!route)return null;
 const arrival=route.at(-1)??unit;
 const entrance=entrances.find(p=>distance(p,arrival)<1e-6);
 const cells=entrance&&corridors.get(entrance);
 if(!cells)return null;
 const isGate=target.fortificationKind==="gate-small"||target.fortificationKind==="gate-large";
 const seconds=MINING_SECONDS+(cells.length-1)*1.25+(isWall(target)?0:isGate?2:5);
 const damage=isWall(target)?MINING_DAMAGE:isGate?390:330;
 return {route,tunnel:{cells,seconds,damage}};
}
export function assignMiningCore(grid:WorldGrid,unit:GameEntity,target:GameEntity):boolean{
 if(unit.kind!=="unit"||unit.unitClass!=="miners"||unit.health<=0||unit.team===target.team||target.team==="neutral"||!isMiningTarget(target)||unit.garrisonId||unit.garrisonEntryPoint)return false;
 if(unit.miningTargetId===target.id&&unit.miningTunnel?.cells.every(p=>canTunnel(grid,p)))return true;
 const approach=miningApproach(grid,unit,target);if(!approach)return false;
 clearMovementOrder(unit);resetCombatTarget(unit);unit.garrisonTargetId=undefined;unit.crownRoute=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.holdPosition=false;
 unit.miningProgress=0;unit.miningTunnel=approach.tunnel;
 unit.miningTargetId=target.id;installRoute(unit,approach.route);return true;
}
export function advanceMining(grid:WorldGrid,entities:GameEntity[],delta:number):void{
 const byId=new Map(entities.map(e=>[e.id,e]));
 for(const unit of entities){
  if(unit.health<=0||!unit.miningTargetId)continue;
  const target=byId.get(unit.miningTargetId);
  if(!target||target.team===unit.team||!isMiningTarget(target)){
   unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;clearMovementOrder(unit);continue;
  }
  const entrance=unit.miningTunnel?.cells[0];
  if(!entrance||!unit.miningTunnel?.cells.every(p=>canTunnel(grid,p))){
   const legacyProgress=entrance?0:unit.miningProgress??0;
   unit.miningTunnel=undefined;
   if(assignMiningCore(grid,unit,target))unit.miningProgress=legacyProgress;
   else{unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;clearMovementOrder(unit);}
   continue;
  }
  if(unit.moveTarget||unit.movementOrders?.length)continue;
  if(distance(unit,entrance)>2){
   unit.miningTunnel=undefined;
   if(!assignMiningCore(grid,unit,target)){unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;}
   continue;
  }
  const tunnel=unit.miningTunnel!;
  unit.miningProgress=Math.min(tunnel.seconds,(unit.miningProgress??0)+Math.max(0,delta));
  if(unit.miningProgress+1e-8>=tunnel.seconds){
   target.health=Math.max(0,target.health-tunnel.damage);
   unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
  }
 }
}
