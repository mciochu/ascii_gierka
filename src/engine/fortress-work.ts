/** Original fortress work and garrison mechanics shared by both game modes. */
import type {GameEntity} from "./world.ts";
import {worldToCell,tileAt,worldPositionForCell,type WorldGrid} from "./grid.ts";
import {repairInvalidPosition,planMovementRoute,clearMovementOrder,installRoute} from "./movement.ts";
import {distance} from "./unit-ai.ts";
import {specialBuildingType,canGarrisonClass} from "./special-buildings.ts";
import {garrisonCapacity,resetCombatTarget,structureType} from "./battle.ts";
import {canWorkMoat} from "./warfare.ts";
import {removeFortificationFromTile} from "./fortifications.ts";
export function leaveGarrisonCore(grid:WorldGrid,entities:GameEntity[],unit:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  unit.garrisonTargetId=undefined;
  if(!unit.garrisonId)return;
  unit.garrisonId=undefined;unit.holdPosition=false;resetCombatTarget(unit);
  const reserved=new Set(entities.filter(e=>e!==unit&&e.kind==="unit"&&e.health>0&&!e.garrisonId).map(e=>{const t=worldToCell(grid,e);return t?t.col+":"+t.row:"";}));
  repairInvalidPosition(grid,unit,reserved);onMove?.(unit);
}
export function releaseGarrisonCore(grid:WorldGrid,entities:GameEntity[],building:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  for(const unit of entities)if(unit.garrisonId===building.id||unit.garrisonTargetId===building.id)leaveGarrisonCore(grid,entities,unit,onMove);
}
export function issueGarrisonCore(grid:WorldGrid,entities:GameEntity[],units:GameEntity[],building:GameEntity,onMove?:(unit:GameEntity,building?:GameEntity)=>void):string {
  const capacity=garrisonCapacity(building);
  let free=capacity-entities.filter(e=>e.garrisonId===building.id||e.garrisonTargetId===building.id).length;
  if(free<=0)return "Załoga jest pełna.";
  const wall=!!building.fortificationKind;
  const team=units[0]?.team,hostile=team!==building.team;
  if(hostile&&!wall)return "Wspinanie jest możliwe tylko na mur wroga.";
  const stair=wall&&!hostile?entities.find(e=>specialBuildingType(structureType(e))==="stairs"&&e.team===team&&e.health>0&&distance(e,building)<=grid.tileWidth*1.1):undefined;
  const ladder=wall?entities.find(e=>["laddermen","siege-tower"].includes(e.unitClass??"")&&e.team===team&&e.health>0&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2):undefined;
  if(wall&&!stair&&!ladder&&!units.some(u=>u.unitClass==="assassins"))return "Potrzebujesz schodów przy murze, drabiniarza lub wieży oblężniczej.";
  let assigned=0;
  for(const unit of units){
    if(free<=0)break;
    if((wall&&!stair&&!ladder&&unit.unitClass!=="assassins")||unit.team!==team||!canGarrisonClass(unit.unitClass)||unit.unitClass==="dogs"||unit.garrisonId===building.id||unit.garrisonTargetId===building.id)continue;
    leaveGarrisonCore(grid,entities,unit,onMove);const dest=stair??building;
    const route=planMovementRoute(grid,unit,dest);if(!route)continue;
    clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;
    unit.garrisonTargetId=building.id;installRoute(unit,route);free--;assigned++;
  }
  return assigned?"Jednostki wchodzą na fortyfikację: "+assigned:"Brak dostępnej drogi lub odpowiednich jednostek.";
}
export function advanceGarrisons(grid:WorldGrid,entities:GameEntity[],onMove?:(unit:GameEntity,building?:GameEntity)=>void):void {
  for(const unit of entities){
    if(!unit.garrisonTargetId||unit.moveTarget||unit.movementOrders?.length)continue;
    const building=entities.find(e=>e.id===unit.garrisonTargetId&&e.health>0);
    unit.garrisonTargetId=undefined;
    if(!building||building.team!==unit.team&&unit.unitClass!=="assassins"&&!entities.some(e=>["laddermen","siege-tower"].includes(e.unitClass??"")&&e.team===unit.team&&e.health>0&&!e.siegeBuildRemaining&&distance(e,building)<=grid.tileWidth*2)||distance(unit,building)>grid.tileWidth*(Math.max(building.footprintWidth??1,building.footprintHeight??1)/2+2))continue;
    const occupied=entities.filter(e=>e.garrisonId===building.id);
    if(occupied.length>=garrisonCapacity(building))continue;
    const slot=Array.from({length:garrisonCapacity(building)},(_,i)=>({x:building.x+(i%3-1)*8,y:building.y+(Math.floor(i/3)-1)*8})).find(p=>!occupied.some(o=>distance(o,p)<4));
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


