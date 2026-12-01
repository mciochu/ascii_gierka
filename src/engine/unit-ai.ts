import { findGridPath, tileAt, worldPositionForCell, worldToCell, type WorldGrid, type WorldPoint } from "./grid.ts";
import type { GameEntity } from "./world.ts";

export const RANGED_CLASSES = new Set(["archers", "crossbowmen", "arab-archers", "horse-archers"]);
const NONCOMBAT_CLASSES = new Set(["villagers", "priests", "messengers"]);
export type CombatUnit = Pick<GameEntity, "id" | "x" | "y" | "team" | "kind" | "health" | "unitClass" | "attackRange" | "attackDamage" | "stance" | "holdPosition" | "footprintCol" | "footprintRow" | "footprintWidth" | "footprintHeight" | "fortificationKind">;
export const isRangedUnit = (unit: Pick<GameEntity, "unitClass">): boolean => RANGED_CLASSES.has(unit.unitClass ?? "");
export const canFight = (unit: CombatUnit): boolean => unit.kind === "unit" && unit.health > 0 && unit.team !== "neutral" && !NONCOMBAT_CLASSES.has(unit.unitClass ?? "") && (unit.attackDamage ?? 9) > 0;
export const isHostile = (unit: CombatUnit, target: CombatUnit): boolean =>
  target.health > 0 && target.team !== "neutral" && unit.team !== "neutral" && unit.team !== target.team &&
  target.fortificationKind !== "moat" && target.fortificationKind !== "moat-plan";
export const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(a.x-b.x,a.y-b.y);

/** Building combat uses its occupied perimeter, not its inaccessible center. */
export function nearestAttackPoint(grid: WorldGrid, unit: WorldPoint, target: CombatUnit): WorldPoint {
  if (target.kind !== "building" || target.footprintCol === undefined || target.footprintRow === undefined) return target;
  const left=target.footprintCol*grid.tileWidth, top=target.footprintRow*grid.tileHeight;
  const right=left+(target.footprintWidth??1)*grid.tileWidth, bottom=top+(target.footprintHeight??1)*grid.tileHeight;
  return {x:Math.max(left,Math.min(right,unit.x)),y:Math.max(top,Math.min(bottom,unit.y))};
}

export function attackRange(grid: WorldGrid, unit: CombatUnit, target: CombatUnit): number {
  const base=unit.attackRange??52;
  if (!isRangedUnit(unit)) return base;
  const a=worldToCell(grid,unit), b=worldToCell(grid,target);
  return base+Math.max(0,(a?.elevation??0)-(b?.elevation??0))*grid.tileWidth*2;
}

export function attackDistance(grid: WorldGrid, unit: CombatUnit, target: CombatUnit): number {
  return distance(unit,nearestAttackPoint(grid,unit,target));
}

/** Ranged units use their shot range. Melee must have a clear approach to
 * the target edge, not hit through unrelated walls or impassable terrain. */
export function canStrike(grid:WorldGrid,unit:CombatUnit,target:CombatUnit):boolean {
  const edge=nearestAttackPoint(grid,unit,target), d=distance(unit,edge);
  if(d>attackRange(grid,unit,target))return false;
  if(isRangedUnit(unit)||d<1e-6)return true;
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
  if (isRangedUnit(unit)) return (unit.attackRange??52)+grid.tileWidth*6;
  if (unit.holdPosition || unit.stance==="stand-ground") return unit.attackRange??52;
  return Math.max(unit.attackRange??52,grid.tileWidth*(unit.stance==="aggressive"?8:6));
}

export function pursuitRadius(grid: WorldGrid, unit: CombatUnit): number {
  return grid.tileWidth*(unit.stance==="aggressive"?10:8);
}

export function mayPursueAutomatically(grid: WorldGrid, unit: CombatUnit, target: CombatUnit, origin: WorldPoint): boolean {
  if (isRangedUnit(unit)||unit.holdPosition||unit.stance==="stand-ground") return false;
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
  nearest(grid:WorldGrid,unit:CombatUnit,origin:WorldPoint):T|undefined {
    const radius=acquisitionRadius(grid,unit);
    let best:T|undefined, score=Infinity;
    const consider=(target:T):void=>{
      if(!isHostile(unit,target))return;
      const d=attackDistance(grid,unit,target);
      if(d>radius||!automaticTargetValid(grid,unit,target,origin))return;
      // Prefer nearby opposing soldiers over attacking a building.
      const rank=d+(target.kind==="building"?grid.tileWidth*2:0);
      if(rank<score){score=rank;best=target;}
    };
    for(let y=Math.floor((unit.y-radius)/this.cellSize);y<=Math.floor((unit.y+radius)/this.cellSize);y++)
      for(let x=Math.floor((unit.x-radius)/this.cellSize);x<=Math.floor((unit.x+radius)/this.cellSize);x++)
        for(const target of this.buckets.get(this.key(x,y))??[])consider(target);
    for(const target of this.large)consider(target);
    return best;
  }
}

/** Safe straight segment, including diagonal corner checks, for route shortcuts. */
export function walkableSegment(grid:WorldGrid,from:WorldPoint,to:WorldPoint):boolean {
  const length=distance(from,to);
  const steps=Math.max(1,Math.ceil(length/(Math.min(grid.tileWidth,grid.tileHeight)*0.24)));
  let previous=worldToCell(grid,from);
  const start=previous;
  for(let i=1;i<=steps;i++){
    const t=i/steps;
    const next=worldToCell(grid,{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t});
    if(!next||(!next.walkable && (next.col!==start?.col||next.row!==start?.row)))return false;
    if(previous&&next.col!==previous.col&&next.row!==previous.row&&
      (!tileAt(grid,next.col,previous.row)?.walkable||!tileAt(grid,previous.col,next.row)?.walkable))return false;
    previous=next;
  }
  return true;
}

/** Compress short waypoint staircases while preserving obstacle checks. */
export function smoothRoute(grid:WorldGrid,start:WorldPoint,route:readonly WorldPoint[]):WorldPoint[]{
  const result:WorldPoint[]=[];
  let from=start,i=0;
  while(i<route.length){
    let j=Math.min(route.length-1,i+4);
    while(j>i&&!walkableSegment(grid,from,route[j]!))j--;
    result.push(route[j]!);from=route[j]!;i=j+1;
  }
  return result;
}

export interface MovingUnit extends WorldPoint {moveTarget?:WorldPoint;movementQueue?:WorldPoint[]}
/** Spend the full movement budget across waypoint boundaries, no per-cell pause
 * or teleport. Blocked segments return control to the caller for replanning. */
export function advanceUnitRoute(grid:WorldGrid,unit:MovingUnit,budget:number):"moving"|"arrived"|"blocked" {
  if(!unit.moveTarget)return "arrived";
  for(let i=0;i<32&&unit.moveTarget;i++){
    const target=unit.moveTarget;
    const d=distance(unit,target);
    if(d<1e-6){unit.moveTarget=unit.movementQueue?.shift();continue;}
    if(budget<=0)return "moving";
    const step=Math.min(d,budget);
    const next={x:unit.x+(target.x-unit.x)*step/d,y:unit.y+(target.y-unit.y)*step/d};
    if(!walkableSegment(grid,unit,next))return "blocked";
    unit.x=next.x;unit.y=next.y;budget-=step;
    if(step>=d-1e-6)unit.moveTarget=unit.movementQueue?.shift();
    else return "moving";
  }
  return unit.moveTarget?"moving":"arrived";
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
  for(const candidate of candidates.slice(0,4)){
    if(walkableSegment(grid,unit,candidate.point))return [candidate.point];
    const route=findGridPath(grid,unit,candidate.point,origin?800:undefined);
    if(!route)continue;
    if(origin&&(route.some(p=>distance(origin,p)>pursuitRadius(grid,unit))||
      route.reduce((n,p,i)=>n+distance(i?route[i-1]!:unit,p),0)>pursuitRadius(grid,unit)*1.5))continue;
    return smoothRoute(grid,unit,route.length?route:[candidate.point]);
  }
  return null;
}
