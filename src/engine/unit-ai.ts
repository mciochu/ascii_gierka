import {projectileKind,projectileLaunchPoint,projectileImpactPoint,projectileArc} from "./projectiles.ts";
import { tileAt, worldPositionForCell, worldToCell, type WorldGrid, type WorldPoint } from "./grid.ts";
import type { GameEntity } from "./world.ts";
import {isSiegeMachine} from "./siege.ts";
import { routeToExact } from "./movement.ts";
import {crownProfile} from "./special-buildings.ts";
export { walkableSegment, smoothRoute, advanceUnitRoute } from "./movement.ts";

export const RANGED_CLASSES = new Set(["archers", "crossbowmen", "arab-archers", "horse-archers", "slingers", "fire-throwers","catapult","trebuchet"]);
const NONCOMBAT_CLASSES = new Set(["villagers", "priests", "messengers", "engineers", "laddermen"]);
export type CombatUnit = Pick<GameEntity, "id" | "x" | "y" | "team" | "kind" | "health" | "unitClass" | "combatOrder" | "attackRange" | "attackDamage" | "stance" | "holdPosition" | "footprintCol" | "footprintRow" | "footprintWidth" | "footprintHeight" | "fortificationKind" | "structureType" | "garrisonId" | "garrisonType" | "heightZ" | "platformId" | "siegeBuildRemaining">;
export const isRangedUnit = (unit: Pick<GameEntity, "unitClass">): boolean => RANGED_CLASSES.has(unit.unitClass ?? "");
export const canFight = (unit: CombatUnit): boolean => unit.kind === "unit" && unit.health > 0 && !(unit.siegeBuildRemaining&&unit.siegeBuildRemaining>0) && unit.team !== "neutral" && !NONCOMBAT_CLASSES.has(unit.unitClass ?? "") && (unit.attackDamage ?? 9) > 0;
export const isHostile = (unit: CombatUnit, target: CombatUnit): boolean =>
  target.health > 0 && target.team !== "neutral" && unit.team !== "neutral" && unit.team !== target.team &&
  (!isSiegeMachine(unit.unitClass)||target.kind==="building") && !(unit.unitClass==="miners"&&target.kind==="building"&&(["wall-high","wall-low","gate-small","gate-large"].includes(target.fortificationKind??"")||target.structureType==="watchtower"||target.structureType?.startsWith("tower"))) && target.fortificationKind !== "moat" && target.fortificationKind !== "moat-plan";
export const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(a.x-b.x,a.y-b.y);

/** Building combat uses its occupied perimeter, not its inaccessible center. */
export function nearestAttackPoint(grid: WorldGrid, unit: WorldPoint, target: CombatUnit): WorldPoint {
  if (target.kind !== "building" || target.footprintCol === undefined || target.footprintRow === undefined) return target;
  const left=target.footprintCol*grid.tileWidth, top=target.footprintRow*grid.tileHeight;
  const right=left+(target.footprintWidth??1)*grid.tileWidth, bottom=top+(target.footprintHeight??1)*grid.tileHeight;
  return {x:Math.max(left,Math.min(right,unit.x)),y:Math.max(top,Math.min(bottom,unit.y))};
}

export function attackRange(grid: WorldGrid, unit: CombatUnit, target: CombatUnit): number {
  const base=(unit.attackRange??52)+(unit.garrisonId&&isRangedUnit(unit)?grid.tileWidth*crownProfile(unit.garrisonType).rangeCells:0);
  if (!isRangedUnit(unit)) return base;
  const a=worldToCell(grid,unit), b=worldToCell(grid,target);
  return base+Math.max(0,(a?.elevation??0)-(b?.elevation??0))*grid.tileWidth*2;
}
export function combatElevation(grid:WorldGrid,entity:CombatUnit):number{
 return (worldToCell(grid,entity)?.elevation??0)+(entity.heightZ!==undefined?entity.heightZ/grid.heightStep:entity.garrisonId?crownProfile(entity.garrisonType).height:0);
}

export function attackDistance(grid: WorldGrid, unit: CombatUnit, target: CombatUnit): number {
  return distance(unit,nearestAttackPoint(grid,unit,target));
}

/** Ranged units use their shot range. Melee must have a clear approach to
 * the target edge, not hit through unrelated walls or impassable terrain. */
export function canStrike(grid:WorldGrid,unit:CombatUnit,target:CombatUnit):boolean {
  const edge=nearestAttackPoint(grid,unit,target), d=distance(unit,edge);
  if(d>attackRange(grid,unit,target))return false;
  if(!isRangedUnit(unit)&&target.kind==="unit"&&(unit.platformId||target.platformId)){
    if(unit.platformId!==target.platformId||Math.abs((unit.heightZ??0)-(target.heightZ??0))>grid.heightStep)return false;
    if(unit.platformId&&unit.platformId===target.platformId)return true;
  }
  if(target.garrisonId&&!isRangedUnit(unit)&&!unit.garrisonId)return false;
  if(isRangedUnit(unit)){
    // Test against opaque spatial structures. A shooter standing on the roof
    // can fire outward; the addressed building itself remains a valid target.
    const kind=projectileKind(unit.unitClass),start=projectileLaunchPoint(grid,unit,kind),end=projectileImpactPoint(grid,start,target);
    const arc=projectileArc(kind,start,end);
    const count=Math.ceil(d/(Math.min(grid.tileWidth,grid.tileHeight)*.3));
    for(let i=1;i<count;i++){
      const t=i/count,tile=worldToCell(grid,{x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t});
      if(!tile)return false;
      const id=tile.structureId??tile.fortificationId;
      const ownSupport=!!id&&(id===target.id||id===unit.garrisonId||id===target.garrisonId);
      if(Math.max(0,tile.elevation)*grid.heightStep+(ownSupport?0:tile.structureHeight??0)>start.z+(end.z-start.z)*t+4*arc*t*(1-t))return false;
    }
    return true;
  }
  if(d<1e-6)return true;
  const steps=Math.max(1,Math.ceil(d/(Math.min(grid.tileWidth,grid.tileHeight)*0.2)));
  let previous=worldToCell(grid,unit);
  for(let i=1;i<=steps;i++){
    const t=i/steps;
    const tile=worldToCell(grid,{x:unit.x+(edge.x-unit.x)*t,y:unit.y+(edge.y-unit.y)*t});
    if(!tile)return false;
    const targetCell=target.kind==="building" && (tile.structureId===target.id||tile.fortificationId===target.id);
    if(!tile.walkable&&!targetCell&&tile!==previous)return false;
    if(previous&&tile.col!==previous.col&&tile.row!==previous.row&&
      (!tileAt(grid,tile.col,previous.row)?.walkable||!tileAt(grid,previous.col,tile.row)?.walkable))return false;
    previous=tile;
    if(targetCell)return true;
  }
  return true;
}

/** Melee awareness is local even in aggressive stance. Ranged units use actual
 * shot range, never an unlimited search or automatic pursuit. */
export function acquisitionRadius(grid: WorldGrid, unit: CombatUnit): number {
  if (isRangedUnit(unit)) return (unit.attackRange??52)+grid.tileWidth*(unit.garrisonId?crownProfile(unit.garrisonType).visionCells:8);
  if (unit.holdPosition || unit.stance==="stand-ground") return unit.attackRange??52;
  return Math.max(unit.attackRange??52,grid.tileWidth*(unit.stance==="aggressive"?8:6));
}

export function pursuitRadius(grid: WorldGrid, unit: CombatUnit): number {
  return grid.tileWidth*(unit.stance==="aggressive"?10:8);
}

export function mayPursueAutomatically(grid: WorldGrid, unit: CombatUnit, target: CombatUnit, origin: WorldPoint): boolean {
  if (isRangedUnit(unit)||unit.garrisonId||unit.holdPosition||unit.stance==="stand-ground") return false;
  const radius=pursuitRadius(grid,unit);
  return distance(unit,origin)<=radius && distance(origin,nearestAttackPoint(grid,origin,target))<=radius &&
    attackDistance(grid,unit,target)<=radius;
}

export function automaticTargetValid(grid: WorldGrid, unit: CombatUnit, target: CombatUnit, origin: WorldPoint): boolean {
  if(!isHostile(unit,target)) return false;
  const inRange=canStrike(grid,unit,target);
  if(isRangedUnit(unit)||unit.holdPosition||unit.stance==="stand-ground") return inRange;
  return mayPursueAutomatically(grid,unit,target,origin);
}

/** Spatial buckets: search only neighboring cells, never all soldiers for each soldier. */
export function compareCombatOrder(a:CombatUnit,b:CombatUnit):number{
 return (a.combatOrder??Math.floor(a.y/25)*2048+Math.floor(a.x/25))-
  (b.combatOrder??Math.floor(b.y/25)*2048+Math.floor(b.x/25))||
  (a.unitClass??a.structureType??"").localeCompare(b.unitClass??b.structureType??"")||a.y-b.y||a.x-b.x;
}

export class CombatSpatialIndex<T extends CombatUnit> {
  private buckets=new Map<string,T[]>();
  private large:T[]=[];
  private readonly cellSize:number;
  constructor(entities: readonly T[],cellSize=200) {
    this.cellSize=cellSize;
    for(const entity of entities) {
      if(entity.health<=0||entity.team==="neutral")continue;
      if(entity.kind==="building"){this.large.push(entity);continue;}
      const key=this.key(Math.floor(entity.x/cellSize),Math.floor(entity.y/cellSize));
      const bucket=this.buckets.get(key);
      if(bucket)bucket.push(entity);else this.buckets.set(key,[entity]);
    }
  }
  private key(x:number,y:number):string{return x+":"+y;}
  unitsNear(point:WorldPoint,radius:number):T[]{
    const hits:T[]=[];
    for(let y=Math.floor((point.y-radius)/this.cellSize);y<=Math.floor((point.y+radius)/this.cellSize);y++){
      for(let x=Math.floor((point.x-radius)/this.cellSize);x<=Math.floor((point.x+radius)/this.cellSize);x++){
        for(const candidate of this.buckets.get(this.key(x,y))??[])hits.push(candidate);
      }
    }
    return hits;
  }
  /** Assassins are concealed from hostile troops until an observer approaches.
   * Query nearby buckets only; no global per-soldier detection scan. */
  visibleTo(grid: WorldGrid, target: CombatUnit, observerTeam: CombatUnit["team"]): boolean {
    if((target.unitClass!=="assassins"&&target.structureType!=="wolf-pit") || target.team===observerTeam || observerTeam==="neutral") return true;
    const radius=grid.tileWidth*(target.structureType==="wolf-pit"?1.5:4), radius2=radius*radius;
    const detects=(observer:T):boolean=>observer.team===observerTeam&&observer.health>0&&
      (observer.x-target.x)**2+(observer.y-target.y)**2<=radius2;
    for(let y=Math.floor((target.y-radius)/this.cellSize);y<=Math.floor((target.y+radius)/this.cellSize);y++)
      for(let x=Math.floor((target.x-radius)/this.cellSize);x<=Math.floor((target.x+radius)/this.cellSize);x++)
        for(const observer of this.buckets.get(this.key(x,y))??[]) if(detects(observer))return true;
    return false;
  }
  nearest(grid:WorldGrid,unit:CombatUnit,origin:WorldPoint,excludeId?:string):T|undefined {
    const radius=acquisitionRadius(grid,unit);
    let best:T|undefined, score=Infinity;
    const consider=(target:T):void=>{
      if(target.id===excludeId||!isHostile(unit,target)||!this.visibleTo(grid,target,unit.team))return;
      const d=attackDistance(grid,unit,target);
      if(d>radius||!automaticTargetValid(grid,unit,target,origin))return;
      // Prefer nearby opposing soldiers over attacking a building.
      const rank=d+(target.kind==="building"?grid.tileWidth*2:0);
      if(rank<score||rank===score&&best&&compareCombatOrder(target,best)<0){score=rank;best=target;}
    };
    for(let y=Math.floor((unit.y-radius)/this.cellSize);y<=Math.floor((unit.y+radius)/this.cellSize);y++)
      for(let x=Math.floor((unit.x-radius)/this.cellSize);x<=Math.floor((unit.x+radius)/this.cellSize);x++)
        for(const target of this.buckets.get(this.key(x,y))??[])consider(target);
    for(const target of this.large)consider(target);
    return best;
  }
}

/** Choose a reachable cell near the attack perimeter, not the occupied target
 * center. Local automatic routes are bounded in length and search work. */
export function approachRoute(grid:WorldGrid,unit:CombatUnit,target:CombatUnit,origin?:WorldPoint,occupied?:ReadonlyMap<string,number>):WorldPoint[]|null {
  const edge=nearestAttackPoint(grid,unit,target);
  const range=attackRange(grid,unit,target);
  const d=distance(unit,edge);
  const desired=Math.max(0,range-Math.min(grid.tileWidth*.55,range*.4));
  const aim=d>0?{x:edge.x+(unit.x-edge.x)*desired/d,y:edge.y+(unit.y-edge.y)*desired/d}:edge;
  const col=Math.floor(aim.x/grid.tileWidth),row=Math.floor(aim.y/grid.tileHeight);
  const candidates:{point:WorldPoint;score:number}[]=[];
  for(let y=row-3;y<=row+3;y++)for(let x=col-3;x<=col+3;x++){
    if(!tileAt(grid,x,y)?.walkable)continue;
    const point=worldPositionForCell(grid,x,y);
    if(!point||distance(point,nearestAttackPoint(grid,point,target))>range||!canStrike(grid,{...unit,...point},target))continue;
    if(origin&&distance(point,origin)>pursuitRadius(grid,unit))continue;
    candidates.push({point,score:distance(unit,point)+(occupied?.get(x+":"+y)??0)*grid.tileWidth*3});
  }
  candidates.sort((a,b)=>a.score-b.score);
  for(const candidate of candidates.slice(0,6)){
    const route=routeToExact(grid,unit,candidate.point,origin?800:18000);
    if(!route)continue;
    if(origin&&(route.some(p=>distance(origin,p)>pursuitRadius(grid,unit))||
      route.reduce((n,p,i)=>n+distance(i?route[i-1]!:unit,p),0)>pursuitRadius(grid,unit)*1.5))continue;
    return route.length?route:[candidate.point];
  }
  return null;
}
