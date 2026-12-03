/** Authoritative order state transitions shared by local play, AI and network sessions. */
import type {GameEntity,UnitStance} from "./world.ts";
import type {WorldGrid,WorldPoint} from "./grid.ts";
import {clearMovementOrder,enqueueMovementOrder} from "./movement.ts";
import {canStrike} from "./unit-ai.ts";
import {resetCombatTarget} from "./battle.ts";

export function orderMove(unit:GameEntity,x:number,y:number,queued:boolean,leaveGarrison:(unit:GameEntity)=>void):boolean {
  leaveGarrison(unit);
  if (unit.attackTargetId || unit.stanceReturnTarget || unit.attackMoveTarget || unit.moatWorkTargetId || unit.miningTargetId) clearMovementOrder(unit);
  resetCombatTarget(unit);
  unit.attackMoveTarget = undefined;
  unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
  unit.moatWorkTargetId = undefined;
  unit.moatWorkMode = undefined;
    unit.moatWorkPoint = undefined;
    unit.moatRouteRetry = undefined;
  unit.stanceReturnTarget = undefined;
  unit.holdPosition = false;
  enqueueMovementOrder(unit, {x,y}, queued);
  return true;
}

export function orderAttack(grid:WorldGrid,unit:GameEntity,target:GameEntity,leaveGarrison:(u:GameEntity)=>void):void{
    if(unit.garrisonId&&canStrike(grid,unit,target)){unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;resetCombatTarget(unit);unit.attackTargetId=target.id;unit.holdPosition=true;return;}
    leaveGarrison(unit);
    unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moatWorkPoint = undefined;
    unit.moatRouteRetry = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.attackTargetId = target.id;
    unit.attackMoveTarget = undefined;
    unit.stanceReturnTarget = undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
    unit.holdPosition = false;
}
export function orderAttackMove(unit:GameEntity,point:WorldPoint,leaveGarrison:(u:GameEntity)=>void):void{
    leaveGarrison(unit);
    clearMovementOrder(unit);
    unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moatWorkPoint = undefined;
    unit.moatRouteRetry = undefined;
    resetCombatTarget(unit);
    unit.holdPosition = false;
    if (unit.stance === "stand-ground") unit.stance = "defensive";
    unit.stanceReturnTarget = undefined;
    unit.attackMoveTarget = point;
    if(unit.combatRouteAttempts)unit.combatRouteAttempts=undefined;
    unit.pathRetryCooldown = 0;
}
export function orderStop(unit:GameEntity):void{
    unit.garrisonTargetId=undefined;
    unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moatWorkPoint = undefined;
    unit.moatRouteRetry = undefined;
    unit.moveTarget = undefined;
    unit.attackMoveTarget = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.movementQueue = [];
    unit.holdPosition = false;
    unit.stance = "defensive";
    unit.stanceReturnTarget = undefined;
}
export function orderStance(unit:GameEntity,stance:UnitStance):void{
    unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moatWorkPoint = undefined;
    unit.moatRouteRetry = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.attackMoveTarget = undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
    unit.garrisonTargetId=undefined;
    unit.stance = stance;
    unit.holdPosition = !!unit.garrisonId || stance === "stand-ground";
    unit.stanceReturnTarget = stance === "stand-ground" ? undefined : { x: unit.x, y: unit.y };
}
