import {advancePlatforms} from "./building-platforms.ts";
/** One military-world update, independent of graphical or network runtime. */
import type {GameEntity} from "./world.ts";
import {advanceBattle,advanceCombatMovement,fairUnitOrder,type BattleContext} from "./battle.ts";
import {MovementCrowd} from "./movement.ts";
import {advanceGarrisons,advanceMoatWork,advanceCrownTravel,advanceGarrisonExits,advanceMining} from "./fortress-work.ts";

export interface WorldStepHooks {
 removeDefeated(entities:GameEntity[]):void;
 moved?(unit:GameEntity,before:{x:number;y:number}):void;
 garrisonMoved?(unit:GameEntity,building?:GameEntity):void;
 completeMoat(target:GameEntity):boolean;
 fillMoat(target:GameEntity):void;
 dugMoat?(target:GameEntity):void;
}
export function advanceWorldFrame(context:BattleContext,delta:number,cursor:number,hooks:WorldStepHooks):number{
 const defeated=advanceBattle(context,delta);
 hooks.removeDefeated(defeated);
 const units=fairUnitOrder(context.entities.filter(e=>e.kind==="unit"&&e.health>0),context.tick??cursor);
 const crowd=new MovementCrowd<GameEntity>([]);let plans=4;
 for(let i=0;i<units.length;i++){
  const unit=units[(cursor+i)%units.length]!,before={x:unit.x,y:unit.y};
  advanceCombatMovement(context.grid,unit,delta,crowd,()=>{if(plans<=0)return false;plans--;return true;});
  if(before.x!==unit.x||before.y!==unit.y)hooks.moved?.(unit,before);
 }
 advanceGarrisonExits(context.grid,context.entities,delta,hooks.garrisonMoved);
 advanceCrownTravel(context.grid,context.entities,delta,hooks.garrisonMoved);
 advanceGarrisons(context.grid,context.entities,hooks.garrisonMoved,delta);
 advancePlatforms(context.grid,context.entities,delta,hooks.garrisonMoved);
 advanceMining(context.grid,context.entities,delta);
 advanceMoatWork(context.grid,context.entities,delta,hooks.completeMoat,hooks.fillMoat,hooks.dugMoat);
 return units.length?(cursor+4)%units.length:0;
}
