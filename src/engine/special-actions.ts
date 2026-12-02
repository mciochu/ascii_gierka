import type {GameEntity} from "./world.ts";
import {worldToCell,type WorldGrid} from "./grid.ts";
import {garrisonCapacity,structureType} from "./battle.ts";
import {requestGarrisonExit} from "./fortress-work.ts";
import {specialBuildingType,specialSpec,withinRadius} from "./special-buildings.ts";
import {canStrike} from "./unit-ai.ts";
import {unitAttackInterval} from "./warfare.ts";
import {igniteFire,type FireSystemState} from "./fire-system.ts";
export interface SpecialActions {
 spawnDog(building:GameEntity,target:GameEntity):GameEntity|undefined;
 spendPitch():boolean;
 launch(unit:GameEntity,target:GameEntity,damage:number):void;
 moved?(unit:GameEntity,building?:GameEntity):void;
}
/** Active defense actions. Both controllers use identical checks and damage. */
export function activateSpecial(grid:WorldGrid,entities:GameEntity[],fireSystem:FireSystemState,entity:GameEntity,actions:SpecialActions):{ok:boolean;message:string}{
 const ok=(message:string)=>({ok:true,message}),no=(message:string)=>({ok:false,message});
 if(entity.kind!=="building"||entity.health<=0)return no("Budowla jest zniszczona.");
 const type=specialBuildingType(structureType(entity));
 if(garrisonCapacity(entity)>0){
  const crew=entities.filter(u=>u.garrisonId===entity.id&&u.team===entity.team&&u.health>0);
  if(crew.map(u=>requestGarrisonExit(grid,entities,u)).some(Boolean))return ok("Załoga opuszcza fortyfikację.");
  return no("Brak załogi lub dostępnego zejścia.");
 }
 if(type==="tar-pit"){
  const archer=entities.find(e=>e.kind==="unit"&&e.team===entity.team&&e.health>0&&!e.garrisonTargetId&&!e.crownRoute?.length&&!e.miningTargetId&&["archers","arab-archers","horse-archers"].includes(e.unitClass??"")&&canStrike(grid,e,entity)&&entities.some(b=>specialBuildingType(structureType(b))==="braizer"&&b.team===e.team&&b.health>0&&withinRadius(b,e,75))&&(e.attackCooldown??0)<=0);
  if(!archer)return no("Wymagany gotowy łucznik przy koksowniku w zasięgu dołu.");
  actions.launch(archer,entity,0);archer.attackCooldown=unitAttackInterval(archer.unitClass);return ok("Wystrzelono ognistą strzałę w dół ze smołą.");
 }
 const spec=specialSpec(structureType(entity));if(!spec)return no("Brak aktywnej funkcji.");
 const enemies=entities.filter(e=>e.kind==="unit"&&e.team!==entity.team&&e.team!=="neutral"&&e.health>0&&!e.garrisonId&&withinRadius(e,entity,spec.range??0));
 if(!enemies.length)return no("Brak przeciwnika w zasięgu.");
 if(type==="dog-kennel"){
  if((entity.specialStock??0)<=0)return no("Brak psów w klatce.");
  const dog=actions.spawnDog(entity,enemies[0]!);if(!dog)return no("Brak wolnego miejsca przy klatce.");
  dog.attackTargetId=enemies[0]!.id;dog.stance="aggressive";dog.specialProgress=20;entity.specialProgress=0;entity.specialStock!--;return ok("Uwolniono psa bojowego.");
 }
 if(type==="oil-cauldron"){
  if((entity.attackCooldown??0)>0||!entities.some(e=>e.unitClass==="engineers"&&e.team===entity.team&&e.health>0&&!e.siegeJobId&&!e.garrisonId&&!e.garrisonTargetId&&withinRadius(e,entity,75))||!actions.spendPitch())return no("Wymagany inżynier, smoła i gotowy kocioł.");
  for(const enemy of enemies){enemy.health-=spec.damage??60;const tile=worldToCell(grid,enemy);if(tile)igniteFire(fireSystem,tile.col,tile.row,55);}
  entity.attackCooldown=spec.interval??4;return ok("Wylano płonący olej.");
 }
 return no("Brak aktywnej funkcji.");
}
