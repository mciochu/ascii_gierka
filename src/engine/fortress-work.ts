/** Original fortress work and garrison mechanics shared by both game modes. */
import type {GameEntity} from "./world.ts";
import {worldToCell,tileAt,worldPositionForCell,type WorldGrid} from "./grid.ts";
import {repairInvalidPosition,planMovementRoute,clearMovementOrder,installRoute,routeToExact} from "./movement.ts";
import {distance,attackDistance} from "./unit-ai.ts";
import {specialBuildingType,canGarrisonClass} from "./special-buildings.ts";
import {garrisonCapacity,resetCombatTarget,structureType} from "./battle.ts";
import {canWorkMoat} from "./warfare.ts";
import {removeFortificationFromTile} from "./fortifications.ts";
export function leaveGarrisonCore(grid:WorldGrid,entities:GameEntity[],unit:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  unit.garrisonTargetId=undefined;unit.crownRoute=undefined;
  if(!unit.garrisonId)return;
  unit.garrisonId=undefined;unit.holdPosition=false;resetCombatTarget(unit);
  const reserved=new Set(entities.filter(e=>e!==unit&&e.kind==="unit"&&e.health>0&&!e.garrisonId).map(e=>{const t=worldToCell(grid,e);return t?t.col+":"+t.row:"";}));
  repairInvalidPosition(grid,unit,reserved);onMove?.(unit);
}
export function releaseGarrisonCore(grid:WorldGrid,entities:GameEntity[],building:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  for(const unit of entities){if(unit.garrisonId===building.id)leaveGarrisonCore(grid,entities,unit,onMove);else if(unit.garrisonTargetId===building.id||unit.crownRoute?.includes(building.id)){cancelCrownTravel(entities,unit);clearMovementOrder(unit);}}
}
export function issueGarrisonCore(grid:WorldGrid,entities:GameEntity[],units:GameEntity[],building:GameEntity):string {
  const capacity=garrisonCapacity(building);
  let free=capacity-entities.filter(e=>e.garrisonId===building.id||e.garrisonTargetId===building.id).length;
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
    if((wall&&!stair&&!ladder&&unit.unitClass!=="assassins"&&!unit.garrisonId)||unit.team!==team||!canGarrisonClass(unit.unitClass)||unit.unitClass==="dogs"||unit.garrisonId===building.id||unit.garrisonTargetId===building.id)continue;
    if(unit.garrisonId&&wall){const route=crownPath(entities,unit,building);if(route){cancelCrownTravel(entities,unit);clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.crownRoute=route;unit.garrisonTargetId=building.id;free--;assigned++;continue;}}
    if(unit.garrisonId)continue; // do not silently teleport off a wall to try a different path
    const dest=stair??building;
    const route=planMovementRoute(grid,unit,dest);if(!route)continue;
    clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;
    unit.garrisonTargetId=building.id;installRoute(unit,route);free--;assigned++;
  }
  return assigned?"Jednostki wchodzą na fortyfikację: "+assigned:"Brak dostępnej drogi lub odpowiednich jednostek.";
}
export function advanceGarrisons(grid:WorldGrid,entities:GameEntity[],onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  for(const unit of entities){
    if(!unit.garrisonTargetId||unit.crownRoute?.length||unit.moveTarget||unit.movementOrders?.length)continue;
    const building=entities.find(e=>e.id===unit.garrisonTargetId&&e.health>0);
    unit.garrisonTargetId=undefined;
    if(!building||building.team!==unit.team&&unit.unitClass!=="assassins"&&!entities.some(e=>["laddermen","siege-tower"].includes(e.unitClass??"")&&e.team===unit.team&&e.health>0&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2)||distance(unit,building)>grid.tileWidth*(Math.max(building.footprintWidth??1,building.footprintHeight??1)/2+2))continue;
    if(isWall(building)&&building.team===unit.team&&unit.unitClass!=="assassins"&&!entities.some(e=>e.health>0&&e.team===unit.team&&((specialBuildingType(structureType(e))==="stairs"&&distance(e,building)<=grid.tileWidth*1.1)||(["laddermen","siege-tower"].includes(e.unitClass??"")&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2))))continue;
    const occupied=entities.filter(e=>e.garrisonId===building.id);
    if(occupied.length>=garrisonCapacity(building))continue;
    const slot=isWall(building)?{x:building.x,y:building.y}:Array.from({length:garrisonCapacity(building)},(_,i)=>({x:building.x+(i%3-1)*8,y:building.y+(Math.floor(i/3)-1)*8})).find(p=>!occupied.some(o=>distance(o,p)<4));
    if(!slot)continue;
    unit.garrisonId=building.id;unit.x=slot.x;unit.y=slot.y;unit.stance="stand-ground";unit.holdPosition=true;
    onMove?.(unit,building);
  }
}
function moatApproach(grid:WorldGrid,unit: GameEntity, target: GameEntity): { route: { x: number; y: number }[]; point: { x: number; y: number } } | null {
  if (target.gridCol === undefined || target.gridRow === undefined) return null;
  const candidates: { route: { x: number; y: number }[]; point: { x: number; y: number } }[] = [];
  for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const tile = tileAt(grid, target.gridCol + dc!, target.gridRow + dr!);
    if (!tile?.walkable) continue;
    const point = worldPositionForCell(grid, tile.col, tile.row);
    if (!point) continue;
    const route = planMovementRoute(grid, unit, point);
    if (route) candidates.push({ route, point });
  }
  candidates.sort((a, b) => a.route.length - b.route.length);
  return candidates[0] ?? null;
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
  unit.miningTargetId=undefined;unit.miningProgress=undefined;
  unit.moatWorkTargetId = target.id;
  unit.moatWorkMode = mode;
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
    unit.moveTarget = undefined;
    unit.movementQueue = [];
  }
}

export function advanceMoatWork(grid:WorldGrid,entities:GameEntity[],deltaSeconds:number,complete:(target:GameEntity)=>boolean,filled:(target:GameEntity)=>void,dug?:(target:GameEntity)=>void):void {
  const working = new Map<string, { target: GameEntity; diggers: number; fillers: number }>();
  for (const unit of entities) {
    if (unit.kind !== "unit" || !unit.moatWorkTargetId || !unit.moatWorkMode) continue;
    const target = entities.find((entity) => entity.id === unit.moatWorkTargetId);
    const expectedKind = unit.moatWorkMode === "dig" ? "moat-plan" : "moat";
    if (!target || target.fortificationKind !== expectedKind || target.gridCol === undefined || target.gridRow === undefined) {
      unit.moatWorkTargetId = undefined;
      unit.moatWorkMode = undefined;
      continue;
    }
    const center = worldPositionForCell(grid, target.gridCol, target.gridRow);
    if (!center || Math.hypot(unit.x - center.x, unit.y - center.y) > 40) continue;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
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
      const filledTile = tileAt(grid, target.gridCol ?? -1, target.gridRow ?? -1);
      if (filledTile) {
        filledTile.terrain = target.underlyingTerrain ?? "sand";
        filledTile.walkable = true;
        filledTile.buildable = true;
      }
      finishMoatWorkCore(entities,target.id);
      filled(target);
    }
  }
}



/** Crown travel is a separate, bounded graph. Ground pathfinding never treats
 * walls as walkable and every traversed cell must still exist and be unoccupied. */
function isWall(e:GameEntity):boolean{return e.kind==="building"&&e.health>0&&["wall-high","wall-low"].includes(e.fortificationKind??"");}
function adjacent(a:GameEntity,b:GameEntity):boolean{return a.gridCol!==undefined&&a.gridRow!==undefined&&b.gridCol!==undefined&&b.gridRow!==undefined&&Math.abs(a.gridCol-b.gridCol)+Math.abs(a.gridRow-b.gridRow)===1;}
function crownFree(entities:GameEntity[],unit:GameEntity,id:string):boolean{
 return !entities.some(e=>e!==unit&&e.health>0&&(e.garrisonId===id||e.garrisonTargetId===id||e.crownRoute?.includes(id)));
}
export function crownPath(entities:GameEntity[],unit:GameEntity,target:GameEntity):string[]|null{
 const start=entities.find(e=>e.id===unit.garrisonId&&isWall(e));
 if(!start||!isWall(target)||start.team!==target.team)return null;
 const walls=entities.filter(e=>isWall(e)&&e.team===start.team),seen=new Set([start.id]),queue:[GameEntity,string[]][]=[[start,[]]];
 for(let i=0;i<queue.length;i++){
  const [wall,path]=queue[i]!;
  for(const next of walls)if(!seen.has(next.id)&&adjacent(wall,next)&&crownFree(entities,unit,next.id)){
   const route=[...path,next.id];if(next===target)return route;
   seen.add(next.id);queue.push([next,route]);
  }
 }
 return null;
}
export function cancelCrownTravel(entities:GameEntity[],unit:GameEntity):void{
 if(unit.crownRoute?.length){const wall=entities.find(e=>e.id===unit.garrisonId&&isWall(e));if(wall){unit.x=wall.x;unit.y=wall.y;}}
 unit.crownRoute=undefined;unit.garrisonTargetId=undefined;
}
export function advanceCrownTravel(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void{
 const byId=new Map(entities.map(e=>[e.id,e]));
 for(const unit of entities){
  if(unit.health<=0||!unit.crownRoute?.length)continue;
  const from=byId.get(unit.garrisonId??""),next=byId.get(unit.crownRoute[0]!);
  if(!from||!isWall(from)){leaveGarrisonCore(grid,entities,unit,onMove);continue;}
  if(!next||!isWall(next)||from.team!==next.team||!adjacent(from,next)||!crownFree(entities,unit,next.id)){cancelCrownTravel(entities,unit);continue;}
  const d=distance(unit,next),step=Math.min(d,(unit.moveSpeed??76)*0.65*Math.max(0,delta));
  if(d>1e-8){unit.x+=(next.x-unit.x)*step/d;unit.y+=(next.y-unit.y)*step/d;}
  if(d<=step+1e-8){unit.x=next.x;unit.y=next.y;unit.garrisonId=next.id;unit.crownRoute.shift();if(!unit.crownRoute.length)cancelCrownTravel(entities,unit);}
  onMove?.(unit,next);
 }
}

/** Miners perform a timed demolition at a reachable adjacent cell, not a
 * large instantaneous melee multiplier. Progress is private unit state. */
export const MINING_SECONDS=12, MINING_DAMAGE=450;
export function isMiningTarget(e:GameEntity):boolean{
 return e.kind==="building"&&e.health>0&&(["wall-high","wall-low","gate-small","gate-large"].includes(e.fortificationKind??"")||structureType(e)==="watchtower"||structureType(e).startsWith("tower"));
}
function miningApproach(grid:WorldGrid,unit:GameEntity,target:GameEntity){
 const c=target.footprintCol??target.gridCol,r=target.footprintRow??target.gridRow;
 if(c===undefined||r===undefined)return null;
 const width=target.footprintWidth??1,height=target.footprintHeight??1;
 const cells:{col:number;row:number}[]=[];
 for(let x=c;x<c+width;x++)cells.push({col:x,row:r-1},{col:x,row:r+height});
 for(let y=r;y<r+height;y++)cells.push({col:c-1,row:y},{col:c+width,row:y});
 const points=cells.filter(p=>tileAt(grid,p.col,p.row)?.walkable).map(p=>worldPositionForCell(grid,p.col,p.row)!).sort((a,b)=>distance(unit,a)-distance(unit,b));
 for(const p of points){const route=routeToExact(grid,unit,p);if(route)return route;}
 return null;
}
export function assignMiningCore(grid:WorldGrid,unit:GameEntity,target:GameEntity):boolean{
 if(unit.kind!=="unit"||unit.unitClass!=="miners"||unit.health<=0||unit.team===target.team||target.team==="neutral"||!isMiningTarget(target)||unit.garrisonId)return false;
 const route=miningApproach(grid,unit,target);if(!route)return false;
 clearMovementOrder(unit);resetCombatTarget(unit);unit.garrisonTargetId=undefined;unit.crownRoute=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.holdPosition=false;
 if(unit.miningTargetId!==target.id)unit.miningProgress=0;
 unit.miningTargetId=target.id;installRoute(unit,route);return true;
}
export function advanceMining(grid:WorldGrid,entities:GameEntity[],delta:number):void{
 const byId=new Map(entities.map(e=>[e.id,e]));
 for(const unit of entities){
  if(unit.health<=0||!unit.miningTargetId)continue;
  const target=byId.get(unit.miningTargetId);
  if(!target||target.team===unit.team||!isMiningTarget(target)){unit.miningTargetId=undefined;unit.miningProgress=undefined;clearMovementOrder(unit);continue;}
  const close=attackDistance(grid,unit,target)<=grid.tileWidth*1.1;
  if(unit.moveTarget||unit.movementOrders?.length||!close){
   if(!close)unit.miningProgress=0;
   if(!unit.moveTarget&&!unit.movementOrders?.length){const route=miningApproach(grid,unit,target);if(route)installRoute(unit,route);else{unit.miningTargetId=undefined;unit.miningProgress=undefined;}}
   continue;
  }
  unit.miningProgress=Math.min(MINING_SECONDS,(unit.miningProgress??0)+Math.max(0,delta));
  if(unit.miningProgress+1e-8>=MINING_SECONDS){target.health=Math.max(0,target.health-MINING_DAMAGE);unit.miningTargetId=undefined;unit.miningProgress=undefined;}
 }
}
