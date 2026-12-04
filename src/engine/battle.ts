import {platformSpec} from "./building-platforms.ts";
/** Original DOMINIUM battle simulation; UI and transport are adapters. */
import type {GameEntity} from "./world.ts";
import {worldToCell,type WorldGrid} from "./grid.ts";
import {advanceUnitRoute,unitMovementBudget,tickMovementOrder,installRoute,enqueueMovementOrder,planMovementRoute,walkableSegment,MovementCrowd} from "./movement.ts";
import {CombatSpatialIndex,canFight,isHostile,isRangedUnit,canStrike,automaticTargetValid,approachRoute,distance,combatElevation,compareCombatOrder} from "./unit-ai.ts";
import {advanceFireSystem,canCatchFire,igniteFire,type FireSystemState} from "./fire-system.ts";
import {advanceProjectile,projectileDuration,projectileKind,projectileSpeed,projectileLaunchPoint,projectileImpactPoint,projectileSample,type ProjectileKind} from "./projectiles.ts";
import {specialBuildingType,specialSpec,crownProfile,horseStockAfter,withinRadius} from "./special-buildings.ts";
import {canShootWhileMoving,unitAttackInterval,armorDamageMultiplier} from "./warfare.ts";
import {setFortificationGate} from "./fortifications.ts";

export function structureType(e:GameEntity):string{return e.structureType??e.id;}
export interface BattleProjectile {
 id?:string;sourceId?:string;targetId:string;incendiary?:boolean;kind?:ProjectileKind;spatial?:true;start:{x:number;y:number;z?:number};elapsed:number;duration:number;damage:number;
}
export interface BattleHooks {
 launch(unit:GameEntity,target:GameEntity,damage:number):void;
 projectileMoved?(projectile:BattleProjectile,point:{x:number;y:number},target:GameEntity):void;
 projectileRemoved?(projectile:BattleProjectile):void;
 visibility?(entity:GameEntity,index:CombatSpatialIndex<GameEntity>):void;
 gateOccupied?(gate:GameEntity):boolean;
 gatesChanged?():void;
 fireChanged?():void;
 fearMultiplier(unit:GameEntity):number;
}
export interface BattleContext {grid:WorldGrid;entities:GameEntity[];fireSystem:FireSystemState;projectiles:BattleProjectile[];hooks:BattleHooks;tick?:number}
export function createBattleProjectile(unit:GameEntity,target:GameEntity,damage:number,entities:readonly GameEntity[],grid?:WorldGrid):BattleProjectile{
 const kind=projectileKind(unit.unitClass);
 const incendiary=unit.unitClass==="fire-throwers"||(["archers","arab-archers","horse-archers"].includes(unit.unitClass??"")&&entities.some(e=>e.team===unit.team&&e.health>0&&specialBuildingType(structureType(e))==="braizer"&&withinRadius(e,unit,75)));
 const start=grid?projectileLaunchPoint(grid,unit,kind):{x:unit.x,y:unit.y,z:unit.heightZ??0};
 const end=grid?projectileImpactPoint(grid,start,target):target;
 return {targetId:target.id,incendiary,kind,...(grid?{spatial:true as const}:{}),start,elapsed:0,duration:projectileDuration(distance(start,end),projectileSpeed(kind,incendiary)),damage};
}
export function advanceBattleProjectiles(projectiles:BattleProjectile[],delta:number,defeated:GameEntity[],entityById:ReadonlyMap<string,GameEntity>,fireSystem:FireSystemState,grid:WorldGrid,hooks:BattleHooks):void{
 const impacts=new Map<GameEntity,number>();
 const ignition=new Set<GameEntity>();
 for(let index=projectiles.length-1;index>=0;index--){
  const p=projectiles[index]!,target=entityById.get(p.targetId);
  if(!target||target.health<=0){hooks.projectileRemoved?.(p);projectiles.splice(index,1);continue;}
  const progress=advanceProjectile(p,delta),point=projectileSample(grid,p,target,progress);
  hooks.projectileMoved?.(p,point,target);
  if(progress<1)continue;
  const shelter=target.garrisonId?entityById.get(target.garrisonId):undefined;
  const damage=p.damage*(shelter?.crenellated?0.4:shelter?crownProfile(structureType(shelter)).damageTaken:1);
  impacts.set(target,(impacts.get(target)??0)+damage);
  if(p.incendiary&&(target.kind==="unit"||canCatchFire(target))){
   const tile=worldToCell(grid,target);if(tile)igniteFire(fireSystem,tile.col,tile.row,45);
   if(specialBuildingType(structureType(target))==="tar-pit"){if(tile)igniteFire(fireSystem,tile.col,tile.row,95);ignition.add(target);}
  }
  hooks.projectileRemoved?.(p);projectiles.splice(index,1);
 }
 for(const [target,damage] of impacts){
  target.health=ignition.has(target)?0:target.health-damage;
  if(target.health<=0)defeated.push(target);
 }
}
export function resetCombatTarget(unit: GameEntity): void {
  unit.attackTargetId = undefined;
  unit.automaticAttack = undefined;
  unit.combatThinkCooldown = 0;
  unit.combatRouteCooldown = 0;
  unit.combatRouteGoal = undefined;
}

export function advanceCombatMovement(grid:WorldGrid,unit: GameEntity, deltaSeconds: number, _crowd: MovementCrowd<GameEntity>, allowPlan: () => boolean): void {
  if (unit.health <= 0 || unit.garrisonId || (!unit.moveTarget && !unit.movementOrders?.length)) return;
  const budget = unitMovementBudget(unit,deltaSeconds);
  if (unit.movementOrders?.length && !unit.attackTargetId && !unit.moatWorkTargetId && !unit.miningTargetId) {
    tickMovementOrder(grid, unit, budget, deltaSeconds, allowPlan);
  } else {
    const destination = unit.movementQueue?.at(-1) ?? unit.moveTarget;
    const result = advanceUnitRoute(grid, unit, budget);
    if (result === "blocked") {
      installRoute(unit, []);
      if (unit.attackTargetId) unit.combatRouteGoal = undefined;
      else if (!unit.platformTravel && !unit.attackMoveTarget && !unit.stanceReturnTarget && !unit.miningTargetId && destination) enqueueMovementOrder(unit, destination, false);
    }
    if (result === "arrived" && !unit.attackTargetId && unit.attackMoveTarget) unit.attackMoveTarget = undefined;
  }
  // Soldiers may overlap. Only terrain and structure geometry constrain movement.
}
export function setCombatRoute(grid:WorldGrid,unit: GameEntity, destination: { x: number; y: number }): boolean {
  const route = planMovementRoute(grid, unit, destination);
  if (!route) return false;
  installRoute(unit, route);
  if (!route.length && unit.attackMoveTarget) unit.attackMoveTarget = undefined;
  return true;
}

export function garrisonCapacity(entity:GameEntity):number {
  if(entity.kind!=="building"||entity.health<=0)return 0;
  const platform=platformSpec(entity);if(platform)return platform.cells.length;
  if(entity.fortificationKind==="wall-high"||entity.fortificationKind==="wall-low")return 1;
  if(structureType(entity)==="watchtower"||entity.id.startsWith("watchtower-")||entity.id.startsWith("bot-watchtower-"))return 2;
  const type=specialBuildingType(structureType(entity));return type?.startsWith("tower")?(specialSpec(structureType(entity))?.capacity??0):0;
}
export function advanceSpecialBuildings(grid:WorldGrid,entities:GameEntity[],fireSystem:FireSystemState,delta:number,defeated:GameEntity[]):void {
  for(const building of entities){
    if(building.kind!=="building"||building.health<=0)continue;
    const type=specialBuildingType(structureType(building)),spec=specialSpec(structureType(building));
    if(!type||!spec)continue;
    if((type==="stables"||type==="dog-kennel")&&!building.productionPaused){const next=horseStockAfter(building.specialStock??0,building.specialProgress??0,delta,spec.capacity??4,type==="stables"?30:20);building.specialStock=next.stock;building.specialProgress=next.progress;}
    if(type==="oil-cauldron"){
      building.attackCooldown=Math.max(0,(building.attackCooldown??0)-delta);
      const charge=building.oilPreparation;
      if(charge){
        const engineer=entities.find(e=>e.id===charge.engineerId&&e.team===building.team&&e.unitClass==="engineers"&&e.health>0&&!e.siegeJobId&&!e.garrisonId&&!e.garrisonTargetId&&withinRadius(e,building,75));
        if(!engineer)building.oilPreparation=undefined;
        else{
          charge.remaining-=delta;
          if(charge.remaining<=1e-8){
            for(const enemy of entities){
              if(enemy.kind!=="unit"||!isHostile(building,enemy)||enemy.garrisonId||!withinRadius(enemy,building,spec.range??0))continue;
              enemy.health-=spec.damage??60;
              const tile=worldToCell(grid,enemy);if(tile)igniteFire(fireSystem,tile.col,tile.row,55);
            }
            building.oilPreparation=undefined;building.attackCooldown=spec.interval??4;
          }
        }
      }
    }
    if(type==="wolf-pit"||type==="tar-pit"){
      const tile=worldToCell(grid,building);
      if(!tile)continue;
      if(type==="wolf-pit"){
        const enemy=entities.find(e=>e.kind==="unit"&&e.team!==building.team&&e.team!=="neutral"&&e.health>0&&!e.garrisonId&&worldToCell(grid,e)===tile);
        if(enemy){enemy.health-=spec.damage??90;building.health=0;if(enemy.health<=0)defeated.push(enemy);}
      }else if(fireSystem.cells.has(tile.col+","+tile.row)){igniteFire(fireSystem,tile.col,tile.row,90);building.health=0;}
      if(building.health<=0)defeated.push(building);
    }

  }
  for(const e of entities){if(e.unitClass==="dogs"&&e.health>0){e.specialProgress=Math.max(0,(e.specialProgress??20)-delta);if(!e.specialProgress)e.health=0;}if(e.health<=0)defeated.push(e);}
}
/** Rotate the first opportunity within each faction and interleave factions.
 * Global route budgets stay unchanged as players and units enter or leave. */
export function fairUnitOrder(units:readonly GameEntity[],frame:number):GameEntity[]{
 const teams=new Map<GameEntity["team"],GameEntity[]>();
 for(const unit of units){
  const group=teams.get(unit.team);
  if(group)group.push(unit);else teams.set(unit.team,[unit]);
 }
 const groups=[...teams.values()].map(group=>group.sort(compareCombatOrder)).sort((a,b)=>compareCombatOrder(a[0]!,b[0]!));
 if(groups.length<1)return [];
 const order:GameEntity[]=[];
 const max=Math.max(...groups.map(g=>g.length));
 for(let row=0;row<max;row++)for(let i=0;i<groups.length;i++){
  const group=groups[(frame+i)%groups.length]!;
  if(row<group.length)order.push(group[(row+Math.floor(frame/groups.length))%group.length]!);
 }
 return order;
}

export function advanceBattle(context:BattleContext,deltaSeconds:number):GameEntity[] {
  const {grid,entities,fireSystem,projectiles,hooks}=context;
  const defeated: GameEntity[] = [];
  const aliveEntities = entities.filter((entity) => entity.health > 0);
  const aliveUnits = aliveEntities.filter(entity=>entity.kind==="unit"&&entity.team!=="neutral");
  const combatIndex = new CombatSpatialIndex(aliveEntities);
  for(const entity of aliveEntities)if(entity.unitClass==="assassins")hooks.visibility?.(entity,combatIndex);
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  // Keep an open gate passable until hostile units have cleared its tile.
  // Close it once an opposing unit enters the six-cell approach area.
  let gateClosed = false;
  for (const gate of entities) {
    if ((gate.fortificationKind !== "gate-small" && gate.fortificationKind !== "gate-large" && gate.fortificationKind !== "drawbridge") ||
        gate.gateOpen !== true || gate.gateAutoClose === false) continue;
    const gateTile = worldToCell(grid, gate);
    if (!gateTile) continue;
    const opposingUnits = aliveUnits.filter(unit=>unit.team!==gate.team);
    const hostileOnGate = aliveUnits.some((unit) => {
      const tile = worldToCell(grid, unit);
      return tile?.col === gateTile.col && tile?.row === gateTile.row;
    });
    if (hostileOnGate || hooks.gateOccupied?.(gate)) continue;
    const hostileApproaching = opposingUnits.some((unit) => {
      const tile = worldToCell(grid, unit);
      return !!tile && Math.abs(tile.col - gateTile.col) <= 6 && Math.abs(tile.row - gateTile.row) <= 6;
    });
    if (hostileApproaching && setFortificationGate(grid, gate, false)) gateClosed = true;
  }
  if(gateClosed)hooks.gatesChanged?.();
  // Towers provide garrison capacity and protection; ranged soldiers supply their own fire.

  advanceBattleProjectiles(projectiles,deltaSeconds,defeated,entityById,fireSystem,grid,hooks);
  advanceSpecialBuildings(grid,entities,fireSystem,deltaSeconds,defeated);
  defeated.push(...advanceFireSystem(fireSystem, grid, entities, deltaSeconds));
  hooks.fireChanged?.();

  const occupied = new Map<string, number>();
  const reserveApproach = (point: {x:number;y:number}): void => {
    const key = Math.floor(point.x/grid.tileWidth) + ":" + Math.floor(point.y/grid.tileHeight);
    occupied.set(key, (occupied.get(key) ?? 0) + 1);
  };
  for (const unit of aliveEntities) {
    if (unit.kind !== "unit") continue;
    reserveApproach(unit);
    if (unit.attackTargetId && unit.moveTarget) reserveApproach(unit.movementQueue?.at(-1) ?? unit.moveTarget);
  }
  let routeBudget = 8; // bound expensive replanning per simulation frame
  const meleeHits=new Map<GameEntity,number>();
  for (const unit of fairUnitOrder(aliveUnits,context.tick??0)) {
    if (!canFight(unit) || unit.moatWorkTargetId || unit.miningTargetId || unit.garrisonTargetId || unit.garrisonExit || unit.crownRoute?.length) continue;
    unit.attackCooldown = Math.max(0, (unit.attackCooldown ?? 0) - deltaSeconds);
    unit.combatThinkCooldown = Math.max(0, (unit.combatThinkCooldown ?? 0) - deltaSeconds);
    unit.combatBlockedCooldown = Math.max(0,(unit.combatBlockedCooldown??0)-deltaSeconds);
    if (!unit.combatBlockedCooldown) unit.combatBlockedTargetId=undefined;
    unit.combatRouteCooldown = Math.max(0, (unit.combatRouteCooldown ?? 0) - deltaSeconds);
    const standGround = unit.stance === "stand-ground" || unit.holdPosition === true;
    const ranged = isRangedUnit(unit);
    let target = unit.attackTargetId ? entityById.get(unit.attackTargetId) : undefined;
    const origin = unit.stanceReturnTarget ?? { x: unit.x, y: unit.y };
    if (unit.attackTargetId && (!target || !isHostile(unit, target) || !combatIndex.visibleTo(grid,target,unit.team) ||
        (unit.automaticAttack && !automaticTargetValid(grid, unit, target, origin)))) {
      resetCombatTarget(unit);
      unit.moveTarget = undefined;
      unit.movementQueue = [];
      target = undefined;
    }

    // Ordinary move and work orders are not interrupted by opportunistic combat.
    // Attack-move is explicitly allowed to pause and resume.
    const marching = !!unit.movementOrders?.length || (!!unit.moveTarget && (!unit.attackMoveTarget && !unit.stanceReturnTarget || canShootWhileMoving(unit.unitClass)));
    // Mounted archers fire opportunistically without cancelling a move order.
    if (!target && marching && canShootWhileMoving(unit.unitClass) && unit.attackCooldown === 0 && unit.combatThinkCooldown === 0) {
      unit.combatThinkCooldown = 0.25;
      const shot = combatIndex.nearest(grid, unit, {x:unit.x,y:unit.y});
      if (shot && canStrike(grid, unit, shot)) {
        const fear = hooks.fearMultiplier(unit);
        const uphill = combatElevation(grid,unit)<combatElevation(grid,shot)?0.5:1;
        hooks.launch(unit, shot, (unit.attackDamage ?? 9) * fear * uphill *
          armorDamageMultiplier(unit.unitClass, shot.unitClass, true));
        unit.attackCooldown = unitAttackInterval(unit.unitClass);
      }
    }
    if (!target && !marching && unit.combatThinkCooldown === 0) {
      unit.combatThinkCooldown = 0.25;
      const next = combatIndex.nearest(grid, unit, origin, unit.combatBlockedTargetId);
      if (next) {
        unit.stanceReturnTarget ??= { x: unit.x, y: unit.y };
        unit.attackTargetId = next.id;
        unit.automaticAttack = true;
        unit.combatRouteCooldown = 0;
        unit.moveTarget = undefined;
        unit.movementQueue = [];
        target = next;
      }
    }
    if (!target) {
      if (unit.attackMoveTarget) {
        unit.stanceReturnTarget = undefined;
        if (!unit.moveTarget && unit.combatRouteCooldown === 0) {
          if(walkableSegment(grid,unit,unit.attackMoveTarget)){
            if(unit.combatRouteAttempts)unit.combatRouteAttempts=undefined;
            if(distance(unit,unit.attackMoveTarget)<1e-6)unit.attackMoveTarget=undefined;
            else installRoute(unit,[unit.attackMoveTarget]);
          }else if(routeBudget>0){
            routeBudget--;
            unit.combatRouteCooldown=0.6;
            if(setCombatRoute(grid,unit,unit.attackMoveTarget))unit.combatRouteAttempts=undefined;
            else{
              unit.combatRouteAttempts=(unit.combatRouteAttempts??0)+1;
              if(unit.combatRouteAttempts>=7)unit.attackMoveTarget=undefined;
            }
          }
        }
      } else if (unit.stanceReturnTarget) {
        const home = unit.stanceReturnTarget;
        if (distance(home, unit) <= 4 || (worldToCell(grid,home)?.walkable === false && distance(home,unit)<=grid.tileWidth*1.5)) unit.stanceReturnTarget = undefined;
        else if (!unit.moveTarget && unit.combatRouteCooldown === 0 && routeBudget > 0) {
          routeBudget--;
          unit.combatRouteCooldown = 0.6;
          setCombatRoute(grid,unit, home);
        }
      }
      continue;
    }
    const inRange = canStrike(grid, unit, target);
    if (!inRange) {
      // Ranged auto-combat never issues movement, even in aggressive stance.
      // An explicit player attack order may approach firing range.
      if (unit.garrisonId || (unit.automaticAttack && (ranged || standGround))) {
        resetCombatTarget(unit);
        unit.moveTarget = undefined;
        unit.movementQueue = [];
        continue;
      }
      const goalMoved = !unit.combatRouteGoal || distance(unit.combatRouteGoal, target) >= grid.tileWidth;
      if (unit.combatRouteCooldown === 0 && (!unit.moveTarget || goalMoved) && routeBudget > 0) {
        routeBudget--;
        unit.combatRouteCooldown = 0.55;
        const route = approachRoute(grid, unit, target, unit.automaticAttack ? origin : undefined, occupied);
        unit.combatRouteGoal = { x: target.x, y: target.y };
        if (route?.length) {
          reserveApproach(route.at(-1)!);
          unit.moveTarget = route[0];
          unit.movementQueue = route.slice(1);
        } else if (unit.automaticAttack) {
          unit.combatBlockedTargetId=target.id; unit.combatBlockedCooldown=2;
          installRoute(unit, []);
          resetCombatTarget(unit);
          unit.combatThinkCooldown = 0.8;
          unit.combatRouteCooldown = 0.5;
        }
      }
      continue;
    }
    const elevationDifference= combatElevation(grid,unit)-combatElevation(grid,target);
    {
      unit.moveTarget = undefined;
      unit.movementQueue = [];
      unit.combatRouteGoal = undefined;
      if (unit.attackCooldown === 0) {
        const fearDamage = hooks.fearMultiplier(unit);
        const isRanged = ranged;
        const uphillPenalty = isRanged && elevationDifference < 0 ? 0.5 : 1;
        const armorMultiplier = armorDamageMultiplier(unit.unitClass, target.unitClass, isRanged);
        const damage = (unit.attackDamage ?? 9) * fearDamage * uphillPenalty * armorMultiplier;
        if (isRanged) {
          hooks.launch(unit, target, damage);
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
        } else {
          meleeHits.set(target,(meleeHits.get(target)??0)+damage);
          if (unit.unitClass === "slaves" && canCatchFire(target)) {
            const targetTile = worldToCell(grid, target);
            if (targetTile) igniteFire(fireSystem, targetTile.col, targetTile.row, 30);
          }
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
        }
      }
    }
  }


  for(const [target,damage] of meleeHits){
    target.health-=damage;
    if(target.health<=0)defeated.push(target);
  }
  return [...new Set(defeated)];
}
