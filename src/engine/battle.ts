/** Original DOMINIUM battle simulation; UI and transport are adapters. */
import type {GameEntity} from "./world.ts";
import {worldToCell,type WorldGrid} from "./grid.ts";
import {advanceUnitRoute,tickMovementOrder,installRoute,enqueueMovementOrder,planMovementRoute,MovementCrowd} from "./movement.ts";
import {CombatSpatialIndex,canFight,isHostile,isRangedUnit,canStrike,automaticTargetValid,approachRoute,distance} from "./unit-ai.ts";
import {advanceFireSystem,canCatchFire,fireCells,igniteFire,type FireSystemState} from "./fire-system.ts";
import {advanceProjectile,projectileDuration,projectilePointAt} from "./projectiles.ts";
import {specialBuildingType,specialSpec,horseStockAfter,withinRadius} from "./special-buildings.ts";
import {canShootWhileMoving,unitAttackInterval,armorDamageMultiplier} from "./warfare.ts";
import {setFortificationGate} from "./fortifications.ts";
import {worldPositionForCell} from "./grid.ts";

export function structureType(e:GameEntity):string{return e.structureType??e.id;}
export interface BattleProjectile {
 targetId:string;incendiary?:boolean;start:{x:number;y:number};elapsed:number;duration:number;damage:number;
}
export interface BattleHooks {
 launch(unit:GameEntity,target:GameEntity,damage:number):void;
 projectileMoved?(projectile:BattleProjectile,point:{x:number;y:number},target:GameEntity):void;
 projectileRemoved?(projectile:BattleProjectile):void;
 visibility?(entity:GameEntity,index:CombatSpatialIndex<GameEntity>):void;
 gatesChanged?():void;
 fireChanged?():void;
 fillMoat?(unit:GameEntity,moat:GameEntity):void;
 fearMultiplier(unit:GameEntity):number;
 isBot?(unit:GameEntity):boolean;
}
export interface BattleContext {grid:WorldGrid;entities:GameEntity[];fireSystem:FireSystemState;projectiles:BattleProjectile[];hooks:BattleHooks}
export function createBattleProjectile(unit:GameEntity,target:GameEntity,damage:number,entities:readonly GameEntity[]):BattleProjectile{
 const crossbow=unit.unitClass==="crossbowmen",sling=unit.unitClass==="slingers";
 const incendiary=unit.unitClass==="fire-throwers"||(["archers","arab-archers","horse-archers"].includes(unit.unitClass??"")&&entities.some(e=>e.team===unit.team&&e.health>0&&specialBuildingType(structureType(e))==="braizer"&&withinRadius(e,unit,75)));
 return {targetId:target.id,incendiary,start:{x:unit.x,y:unit.y},elapsed:0,duration:projectileDuration(distance(unit,target),incendiary?350:sling?460:crossbow?520:680),damage};
}
export function advanceBattleProjectiles(projectiles:BattleProjectile[],delta:number,defeated:GameEntity[],entityById:ReadonlyMap<string,GameEntity>,fireSystem:FireSystemState,grid:WorldGrid,hooks:BattleHooks):void{
 for(let index=projectiles.length-1;index>=0;index--){
  const p=projectiles[index]!,target=entityById.get(p.targetId);
  if(!target||target.health<=0){hooks.projectileRemoved?.(p);projectiles.splice(index,1);continue;}
  const progress=advanceProjectile(p,delta),point=projectilePointAt(p.start,target,progress);
  hooks.projectileMoved?.(p,point,target);
  if(progress<1)continue;
  const shelter=target.garrisonId?entityById.get(target.garrisonId):undefined;
  target.health-=p.damage*(shelter?.crenellated?0.4:shelter?0.65:1);
  if(p.incendiary&&(target.kind==="unit"||canCatchFire(target))){
   const tile=worldToCell(grid,target);if(tile)igniteFire(fireSystem,tile.col,tile.row,45);
   if(specialBuildingType(structureType(target))==="tar-pit"){if(tile)igniteFire(fireSystem,tile.col,tile.row,95);target.health=0;}
  }
  if(target.health<=0)defeated.push(target);
  hooks.projectileRemoved?.(p);projectiles.splice(index,1);
 }
}
export function resetCombatTarget(unit: GameEntity): void {
  unit.attackTargetId = undefined;
  unit.automaticAttack = undefined;
  unit.combatThinkCooldown = 0;
  unit.combatRouteCooldown = 0;
  unit.combatRouteGoal = undefined;
}

export function advanceCombatMovement(grid:WorldGrid,unit: GameEntity, deltaSeconds: number, crowd: MovementCrowd<GameEntity>, allowPlan: () => boolean): void {
  if (unit.health <= 0 || unit.garrisonId || (!unit.moveTarget && !unit.movementOrders?.length)) return;
  const before = { x: unit.x, y: unit.y };
  const budget = (unit.moveSpeed ?? 92) * deltaSeconds;
  if (unit.movementOrders?.length && !unit.attackTargetId && !unit.moatWorkTargetId) {
    tickMovementOrder(grid, unit, budget, deltaSeconds, allowPlan);
  } else {
    const destination = unit.movementQueue?.at(-1) ?? unit.moveTarget;
    const result = advanceUnitRoute(grid, unit, budget);
    if (result === "blocked") {
      installRoute(unit, []);
      if (unit.attackTargetId) unit.combatRouteGoal = undefined;
      else if (!unit.attackMoveTarget && !unit.stanceReturnTarget && destination) enqueueMovementOrder(unit, destination, false);
    }
    if (result === "arrived" && !unit.attackTargetId && unit.attackMoveTarget) unit.attackMoveTarget = undefined;
  }
  // Soft avoidance never blocks a narrow passage; stationary shooters do not drift.
  if (!unit.attackTargetId) crowd.separate(grid, unit, before);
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
  if(entity.fortificationKind==="wall-high"||entity.fortificationKind==="wall-low")return 1;
  if(structureType(entity)==="watchtower"||entity.id.startsWith("watchtower-")||entity.id.startsWith("bot-watchtower-"))return 2;
  const type=specialBuildingType(structureType(entity));return type?.startsWith("tower")?(specialSpec(structureType(entity))?.capacity??0):0;
}
export function advanceSpecialBuildings(grid:WorldGrid,entities:GameEntity[],fireSystem:FireSystemState,delta:number,defeated:GameEntity[]):void {
  for(const building of entities){
    if(building.kind!=="building"||building.health<=0)continue;
    const type=specialBuildingType(structureType(building)),spec=specialSpec(structureType(building));
    if(!type||!spec)continue;
    if(type==="stables"||type==="dog-kennel"){const next=horseStockAfter(building.specialStock??0,building.specialProgress??0,delta,spec.capacity??4,type==="stables"?30:20);building.specialStock=next.stock;building.specialProgress=next.progress;}
    if(type==="oil-cauldron")building.attackCooldown=Math.max(0,(building.attackCooldown??0)-delta);
    if(type==="wolf-pit"||type==="tar-pit"){
      const tile=worldToCell(grid,building);
      if(!tile)continue;
      if(type==="wolf-pit"){
        const enemy=entities.find(e=>e.kind==="unit"&&e.team!==building.team&&e.team!=="neutral"&&e.health>0&&worldToCell(grid,e)===tile);
        if(enemy){enemy.health-=spec.damage??90;building.health=0;if(enemy.health<=0)defeated.push(enemy);}
      }else if(fireSystem.cells.has(tile.col+","+tile.row)){igniteFire(fireSystem,tile.col,tile.row,90);building.health=0;}
      if(building.health<=0)defeated.push(building);
    }
    if(type==="well"||type==="water-pot"||type==="apothecary"){
      building.attackCooldown=Math.max(0,(building.attackCooldown??0)-delta);
      if(building.attackCooldown>0)continue;building.attackCooldown=spec.interval??1;
      if(type==="apothecary"){
        const patient=entities.find(e=>e.kind==="unit"&&e.team===building.team&&e.health>0&&e.health<e.maxHealth&&withinRadius(e,building,spec.range??150));
        if(patient)patient.health=Math.min(patient.maxHealth,patient.health+8);
      }else for(const fire of fireCells(fireSystem)){const p=worldPositionForCell(grid,fire.col,fire.row);if(p&&withinRadius(p,building,spec.range??150)){fire.intensity-=25;if(fire.intensity<=0)fireSystem.cells.delete(fire.col+","+fire.row);break;}}
    }
  }
  for(const e of entities){if(e.unitClass==="dogs"&&e.health>0){e.specialProgress=Math.max(0,(e.specialProgress??20)-delta);if(!e.specialProgress)e.health=0;}if(e.health<=0)defeated.push(e);}
}
export function advanceBattle(context:BattleContext,deltaSeconds:number):GameEntity[] {
  const {grid,entities,fireSystem,projectiles,hooks}=context;
  const defeated: GameEntity[] = [];
  const aliveEntities = entities.filter((entity) => entity.health > 0);
  const alivePlayerUnits = aliveEntities.filter((entity) => entity.kind === "unit" && entity.team === "player");
  const aliveEnemyUnits = aliveEntities.filter((entity) => entity.kind === "unit" && entity.team === "enemy");
  const combatIndex = new CombatSpatialIndex(aliveEntities);
  for(const entity of aliveEntities)if(entity.unitClass==="assassins")hooks.visibility?.(entity,combatIndex);
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  const moatTargets = entities.filter((entity) => entity.fortificationKind === "moat");
  // Keep an open gate passable until hostile units have cleared its tile.
  // Close it once an opposing unit enters the six-cell approach area.
  let gateClosed = false;
  for (const gate of entities) {
    if ((gate.fortificationKind !== "gate-small" && gate.fortificationKind !== "gate-large" && gate.fortificationKind !== "drawbridge") ||
        gate.gateOpen !== true || gate.gateAutoClose === false) continue;
    const gateTile = worldToCell(grid, gate);
    if (!gateTile) continue;
    const opposingUnits = gate.team === "player" ? aliveEnemyUnits : alivePlayerUnits;
    const hostileOnGate = [...alivePlayerUnits, ...aliveEnemyUnits].some((unit) => {
      const tile = worldToCell(grid, unit);
      return tile?.col === gateTile.col && tile?.row === gateTile.row;
    });
    if (hostileOnGate) continue;
    const hostileApproaching = opposingUnits.some((unit) => {
      const tile = worldToCell(grid, unit);
      return !!tile && Math.abs(tile.col - gateTile.col) <= 6 && Math.abs(tile.row - gateTile.row) <= 6;
    });
    if (hostileApproaching && setFortificationGate(grid, gate, false)) gateClosed = true;
  }
  if(gateClosed)hooks.gatesChanged?.();
  // Avoid duplicate tower fire while an earlier projectile is already
  // certain to defeat the same target.
  const pendingProjectileDamage = new Map<string, number>();
  for (const projectile of projectiles) {
    pendingProjectileDamage.set(projectile.targetId, (pendingProjectileDamage.get(projectile.targetId) ?? 0) + projectile.damage);
  }
  // Watchtowers automatically defend nearby friendly territory. Fortification
  // and terrain cells participate in the same path/line-of-sight grid.
  for (const tower of entities) {
    const towerSpec=specialSpec(structureType(tower));
    const isTower = structureType(tower)==="watchtower"||tower.id.startsWith("watchtower-") || tower.id.startsWith("bot-watchtower-") || (specialBuildingType(structureType(tower))?.startsWith("tower")===true);
    if (!isTower || tower.health <= 0) continue;
    tower.attackCooldown = Math.max(0, (tower.attackCooldown ?? 0) - deltaSeconds);
    if (tower.attackCooldown > 0) continue;
    const enemyTeam = tower.team === "player" ? "enemy" : "player";
    const candidates = enemyTeam === "enemy" ? aliveEnemyUnits : alivePlayerUnits;
    let target: GameEntity | undefined;
    let bestDistanceSquared = (towerSpec?.range??280)**2;
    for (const candidate of candidates) {
      if (candidate.health <= (pendingProjectileDamage.get(candidate.id) ?? 0) || !combatIndex.visibleTo(grid,candidate,tower.team)) continue;
      const dx = candidate.x - tower.x;
      const dy = candidate.y - tower.y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= bestDistanceSquared) continue;
      // Elevated defenders shoot across ground obstacles.
      target = candidate;
      bestDistanceSquared = distanceSquared;
    }
    if (!target) { tower.attackCooldown = 0.2; continue; }
    const damage=towerSpec?.damage??12;
    hooks.launch(tower, target, damage);
    pendingProjectileDamage.set(target.id, (pendingProjectileDamage.get(target.id) ?? 0) + damage);
    tower.attackCooldown = towerSpec?.interval??1.2;
  }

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
  for (const unit of entities) {
    if (!canFight(unit) || unit.moatWorkTargetId || unit.garrisonTargetId) continue;
    unit.attackCooldown = Math.max(0, (unit.attackCooldown ?? 0) - deltaSeconds);
    unit.combatThinkCooldown = Math.max(0, (unit.combatThinkCooldown ?? 0) - deltaSeconds);
    unit.combatBlockedCooldown = Math.max(0,(unit.combatBlockedCooldown??0)-deltaSeconds);
    if (!unit.combatBlockedCooldown) unit.combatBlockedTargetId=undefined;
    unit.combatRouteCooldown = Math.max(0, (unit.combatRouteCooldown ?? 0) - deltaSeconds);
    const standGround = unit.stance === "stand-ground" || unit.holdPosition === true;
    const ranged = isRangedUnit(unit);
    // Enemy attack-move remains strategic; only its opportunistic fights are local.
    if (hooks.isBot?.(unit) && unit.attackMoveTarget && !unit.attackTargetId && !unit.moveTarget) {
      unit.pathRetryCooldown = Math.max(0, (unit.pathRetryCooldown ?? 0) - deltaSeconds);
      if (unit.pathRetryCooldown === 0 && routeBudget > 0) {
        routeBudget--;
        unit.pathRetryCooldown = 1;
        if (!setCombatRoute(grid,unit, unit.attackMoveTarget)) {
          let nearestMoat: GameEntity | undefined;
          let bestDistance = Infinity;
          for (const moat of moatTargets) {
            const d = distance(unit, moat);
            if (d < bestDistance) { bestDistance = d; nearestMoat = moat; }
          }
          if (nearestMoat) hooks.fillMoat?.(unit,nearestMoat);
        }
      }
      if (unit.moatWorkTargetId) continue;
    }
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
        const uphill = (worldToCell(grid,unit)?.elevation ?? 0) < (worldToCell(grid,shot)?.elevation ?? 0) ? 0.5 : 1;
        hooks.launch(unit, shot, (unit.attackDamage ?? 9) * fear * uphill *
          armorDamageMultiplier(unit.unitClass, shot.unitClass, true));
        unit.attackCooldown = unitAttackInterval(unit.unitClass);
      }
    }
    if (!target && !marching && unit.combatThinkCooldown === 0) {
      unit.combatThinkCooldown = 0.2 + (unit.id.length % 5) * 0.025;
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
        if (!unit.moveTarget && unit.combatRouteCooldown === 0 && routeBudget > 0 && !hooks.isBot?.(unit)) {
          routeBudget--;
          unit.combatRouteCooldown = 0.6;
          setCombatRoute(grid,unit, unit.attackMoveTarget);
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
        unit.combatRouteCooldown = 0.45 + (unit.id.length % 4) * 0.06;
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
    const unitTile = worldToCell(grid, unit);
    const targetTile = worldToCell(grid, target);
    const elevationDifference = (unitTile?.elevation ?? 0) - (targetTile?.elevation ?? 0);
    {
      unit.moveTarget = undefined;
      unit.movementQueue = [];
      unit.combatRouteGoal = undefined;
      if (unit.attackCooldown === 0) {
        const fearDamage = hooks.fearMultiplier(unit);
        const isRanged = ranged;
        const uphillPenalty = isRanged && elevationDifference < 0 ? 0.5 : 1;
        const armorMultiplier = armorDamageMultiplier(unit.unitClass, target.unitClass, isRanged);
        const damage = (unit.attackDamage ?? 9) * fearDamage * uphillPenalty * armorMultiplier * (unit.unitClass==="miners"&&target.kind==="building"&&(target.fortificationKind||garrisonCapacity(target)>0)?8:1);
        if (isRanged) {
          hooks.launch(unit, target, damage);
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
        } else {
          target.health -= damage;
          if (unit.unitClass === "slaves" && canCatchFire(target)) {
            const targetTile = worldToCell(grid, target);
            if (targetTile) igniteFire(fireSystem, targetTile.col, targetTile.row, 30);
          }
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
          if (target.health <= 0) defeated.push(target);
        }
      }
    }
  }


  return [...new Set(defeated)];
}
