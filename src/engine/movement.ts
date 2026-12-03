import { findGridPath, tileAt, worldPositionForCell, worldToCell, type WorldGrid, type WorldPoint } from "./grid.ts";

const dist = (a:WorldPoint,b:WorldPoint):number => Math.hypot(a.x-b.x,a.y-b.y);
const clamp = (x:number,min:number,max:number):number => Math.max(min,Math.min(max,x));

/** Exact grid traversal (supercover), including both cells at diagonal corners.
 * No sampling gaps; work is proportional to the number of crossed cells. */
export function visitSegmentCells(from:WorldPoint,to:WorldPoint,tileWidth:number,tileHeight:number,visit:(col:number,row:number)=>boolean):boolean {
  let x=Math.floor(from.x/tileWidth),y=Math.floor(from.y/tileHeight);
  const endX=Math.floor(to.x/tileWidth),endY=Math.floor(to.y/tileHeight);
  if(!visit(x,y))return false;
  const dx=to.x-from.x,dy=to.y-from.y,sx=Math.sign(dx),sy=Math.sign(dy);
  const stepX=dx===0?Infinity:tileWidth/Math.abs(dx);
  const stepY=dy===0?Infinity:tileHeight/Math.abs(dy);
  let tx=dx===0?Infinity:((sx>0?(x+1):x)*tileWidth-from.x)/dx;
  let ty=dy===0?Infinity:((sy>0?(y+1):y)*tileHeight-from.y)/dy;
  while(x!==endX||y!==endY){
    if(x===endX)tx=Infinity;
    if(y===endY)ty=Infinity;
    if(Math.abs(tx-ty)<1e-10){
      if(!visit(x+sx,y)||!visit(x,y+sy))return false;
      x+=sx;y+=sy;tx+=stepX;ty+=stepY;
    }else if(tx<ty){x+=sx;tx+=stepX;}
    else{y+=sy;ty+=stepY;}
    if(!visit(x,y))return false;
  }
  return true;
}

export function walkableSegment(grid:WorldGrid,from:WorldPoint,to:WorldPoint):boolean {
  return visitSegmentCells(from,to,grid.tileWidth,grid.tileHeight,(col,row)=>!!tileAt(grid,col,row)?.walkable);
}

/** Same movement speed and distance budget on every horizontal surface. */
export function unitMovementBudget(unit:{moveSpeed?:number},deltaSeconds:number):number{
  return (unit.moveSpeed??92)*Math.max(0,deltaSeconds);
}

export function smoothRoute(grid:WorldGrid,start:WorldPoint,route:readonly WorldPoint[]):WorldPoint[]{
  const result:WorldPoint[]=[];
  let from=start,i=0;
  while(i<route.length){
    let j=Math.min(route.length-1,i+12);
    while(j>i&&!walkableSegment(grid,from,route[j]!))j--;
    result.push(route[j]!);from=route[j]!;i=j+1;
  }
  return result;
}

export interface MovingUnit extends WorldPoint {moveTarget?:WorldPoint;movementQueue?:WorldPoint[]}
export type MovementResult="moving"|"arrived"|"blocked";
export function advanceUnitRoute(grid:WorldGrid,unit:MovingUnit,budget:number):MovementResult {
  if(!unit.moveTarget)return "arrived";
  for(let i=0;i<32&&unit.moveTarget;i++){
    const target=unit.moveTarget,d=dist(unit,target);
    if(d<1e-6){unit.moveTarget=unit.movementQueue?.shift();continue;}
    if(budget<=0)return "moving";
    const step=Math.min(d,budget),next={x:unit.x+(target.x-unit.x)*step/d,y:unit.y+(target.y-unit.y)*step/d};
    if(!walkableSegment(grid,unit,next))return "blocked";
    unit.x=next.x;unit.y=next.y;budget-=step;
    if(step>=d-1e-6)unit.moveTarget=unit.movementQueue?.shift();else return "moving";
  }
  return unit.moveTarget?"moving":"arrived";
}

function pointKey(grid:WorldGrid,p:WorldPoint):string {
  return Math.floor(p.x/grid.tileWidth)+":"+Math.floor(p.y/grid.tileHeight);
}

/** Find actual walkable destinations around a requested point, including map edges. */
export function destinationCandidates(grid:WorldGrid,desired:WorldPoint,radius=8,reserved?:ReadonlySet<string>):WorldPoint[]{
  const clamped={x:clamp(desired.x,1,grid.columns*grid.tileWidth-1),y:clamp(desired.y,1,grid.rows*grid.tileHeight-1)};
  const center=worldToCell(grid,clamped)!;
  const candidates:WorldPoint[]=[];
  if(center.walkable&&!reserved?.has(pointKey(grid,clamped)))candidates.push(clamped);
  for(let y=center.row-radius;y<=center.row+radius;y++)for(let x=center.col-radius;x<=center.col+radius;x++){
    if(x===center.col&&y===center.row&&candidates.length)continue;
    if(!tileAt(grid,x,y)?.walkable||reserved?.has(x+":"+y))continue;
    candidates.push(worldPositionForCell(grid,x,y)!);
  }
  candidates.sort((a,b)=>dist(a,clamped)-dist(b,clamped));
  return candidates;
}

/** Resolve an order to a reachable, legal endpoint; never fall back to the
 * original blocked click when A* returns an empty same-cell route. */
export function routeToExact(grid:WorldGrid,start:WorldPoint,goal:WorldPoint,maxVisited=18000):WorldPoint[]|null {
  const tile=worldToCell(grid,start);
  if(!tile?.walkable||!worldToCell(grid,goal)?.walkable)return null;
  if(dist(start,goal)<1e-6)return [];
  if(walkableSegment(grid,start,goal))return [goal];
  const raw=findGridPath(grid,start,goal,maxVisited);
  if(!raw)return null;
  // A* uses cell centres. Enter the centre of the current cell first if
  // a sub-cell start would otherwise cut the first corner.
  const center=worldPositionForCell(grid,tile.col,tile.row)!;
  const from=raw[0]&&!walkableSegment(grid,start,raw[0])?center:start;
  const route=smoothRoute(grid,from,raw);
  if(from===center&&dist(start,center)>1e-6)route.unshift(center);
  const last=route.at(-1)??start;
  if(dist(last,goal)>1e-6){
    if(!walkableSegment(grid,last,goal))return null;
    route.push(goal);
  }
  let previous=start;
  return route.every(p=>{const ok=walkableSegment(grid,previous,p);previous=p;return ok;})?route:null;
}

export function planMovementRoute(grid:WorldGrid,start:WorldPoint,desired:WorldPoint,maxVisited=18000):WorldPoint[]|null {
  if(!worldToCell(grid,start)?.walkable)return null;
  const clamped={x:clamp(desired.x,1,grid.columns*grid.tileWidth-1),y:clamp(desired.y,1,grid.rows*grid.tileHeight-1)};
  // A valid but temporarily unreachable goal is retained, not replaced by a
  // different destination on the near side of a closed gate.
  if(worldToCell(grid,clamped)?.walkable)return routeToExact(grid,start,clamped,maxVisited);
  for(const candidate of destinationCandidates(grid,clamped,6).slice(0,6)){
    const route=routeToExact(grid,start,candidate,maxVisited);
    if(route)return route;
  }
  return null;
}

export function installRoute(unit:MovingUnit,route:readonly WorldPoint[]):void {
  // Some goals are mutable buildings. Store coordinates only so a route
  // cannot alias a warehouse inventory or carry it across the WASM boundary.
  const [first,...remaining]=route.map(({x,y})=>({x,y}));
  unit.moveTarget=first;unit.movementQueue=remaining;
}

export interface OrderedUnit extends MovingUnit {
  movementOrders?:WorldPoint[];
  movementRetry?:number;
  patrol?:boolean;
  movementFailures?:number;
}
export function clearMovementOrder(unit:OrderedUnit):void {
  unit.patrol=undefined;
  unit.movementOrders=undefined;unit.movementRetry=0;unit.movementFailures=0;
  installRoute(unit,[]);
}
export function enqueueMovementOrder(unit:OrderedUnit,point:WorldPoint,queued:boolean):void {
  if(!queued||unit.patrol)clearMovementOrder(unit);
  const orders=(unit.movementOrders??=[]);
  if(orders.length<200)orders.push({x:point.x,y:point.y});
}
export function tickMovementOrder(grid:WorldGrid,unit:OrderedUnit,budget:number,delta:number,allowPlan:()=>boolean):MovementResult{
  if(!unit.movementOrders?.length)return "arrived";
  unit.movementRetry=Math.max(0,(unit.movementRetry??0)-delta);
  if(!unit.moveTarget){
    if(unit.movementRetry>0||!allowPlan())return "blocked";
    const route=planMovementRoute(grid,unit,unit.movementOrders[0]!, Math.min(60000,18000+6000*(unit.movementFailures??0)));
    if(!route){
      unit.movementFailures=(unit.movementFailures??0)+1;
      unit.movementRetry=Math.min(3,0.3*unit.movementFailures);
      return "blocked";
    }
    unit.movementFailures=0;installRoute(unit,route);
  }
  const status=advanceUnitRoute(grid,unit,budget);
  if(status==="blocked"){
    installRoute(unit,[]);unit.movementRetry=0.15;return status;
  }
  if(status==="arrived"){
    const reached=unit.movementOrders.shift();
    if(unit.patrol&&reached)unit.movementOrders.push(reached);
    unit.movementRetry=0;
  }
  return status;
}

/** Grid-aligned compact formation. Slots are destinations, never collision
 * reservations. One cell per soldier whenever sufficient terrain is available.
 * A single soldier retains the exact (sub-cell) click. */
export function formationDestinations<T extends WorldPoint>(grid:WorldGrid,units:readonly T[],target:WorldPoint):{unit:T;point:WorldPoint}[]{
 if(!units.length||!Number.isFinite(target.x)||!Number.isFinite(target.y)||!grid.columns||!grid.rows)return [];
 if(units.length===1){const point=destinationCandidates(grid,target,8)[0];return point?[{unit:units[0]!,point}]:[];}
 const n=units.length,cols=Math.min(grid.columns,Math.ceil(Math.sqrt(n))),rows=Math.min(grid.rows,Math.ceil(n/cols));
 const col=clamp(Math.floor(target.x/grid.tileWidth),0,grid.columns-1),row=clamp(Math.floor(target.y/grid.tileHeight),0,grid.rows-1);
 const left=clamp(col-Math.floor((cols-1)/2),0,grid.columns-cols),top=clamp(row-Math.floor((rows-1)/2),0,grid.rows-rows);
 const cx=left+(cols-1)/2,cy=top+(rows-1)/2;
 const slots:WorldPoint[]=[];
 // Expand the rectangle only when terrain or map edges require extra cells.
 // Visit each cell at most once; deterministic tie-breaks are independent of input order.
 const maxRing=Math.max(left,top,grid.columns-left-cols,grid.rows-top-rows);
 for(let ring=0;ring<=maxRing&&slots.length<n;ring++){
  const candidates:{col:number;row:number}[]=[];
  const x0=Math.max(0,left-ring),x1=Math.min(grid.columns-1,left+cols-1+ring),y0=Math.max(0,top-ring),y1=Math.min(grid.rows-1,top+rows-1+ring);
  const add=(x:number,y:number)=>{if(tileAt(grid,x,y)?.walkable)candidates.push({col:x,row:y});};
  if(ring===0){for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)add(x,y);}
  else{
   const north=top-ring,south=top+rows-1+ring,west=left-ring,east=left+cols-1+ring;
   if(north>=0)for(let x=x0;x<=x1;x++)add(x,north);
   if(south<grid.rows)for(let x=x0;x<=x1;x++)add(x,south);
   for(let y=Math.max(y0,north+1);y<=Math.min(y1,south-1);y++){if(west>=0)add(west,y);if(east<grid.columns)add(east,y);}
  }
  candidates.sort((a,b)=>(a.col-cx)**2+(a.row-cy)**2-((b.col-cx)**2+(b.row-cy)**2)||a.row-b.row||a.col-b.col);
  for(const p of candidates){slots.push(worldPositionForCell(grid,p.col,p.row)!);if(slots.length===n)break;}
 }
 if(!slots.length)return [];
 // Ground and elevated surfaces use the same assignment. Sort by rows then
 // columns to preserve spatial order, with stable IDs for coincident soldiers.
 const stable=(u:T)=>String((u as T&{id?:string}).id??"");
 const ordered=[...units].sort((a,b)=>a.y-b.y||a.x-b.x||(stable(a)<stable(b)?-1:stable(a)>stable(b)?1:0));
 const points=[...slots].sort((a,b)=>a.y-b.y||a.x-b.x);
 // If a platform is smaller than the army, share cells only for the overflow.
 // No soldier is permanently rejected solely due to the size of a formation.
 return ordered.map((unit,i)=>({unit,point:{...points[i%points.length]!}}));
}

/** Only moving soldiers are gently separated; this is soft avoidance, not a
 * hard body blocker, so single-cell gates never deadlock. */
export interface CrowdUnit extends MovingUnit {id:string;health:number}
export class MovementCrowd<T extends CrowdUnit> {
  private buckets=new Map<string,T[]>();
  private readonly cellSize=32;
  constructor(units:readonly T[]){
    for(const unit of units)if(unit.health>0){
      const key=this.key(unit.x,unit.y);const bucket=this.buckets.get(key);
      if(bucket)bucket.push(unit);else this.buckets.set(key,[unit]);
    }
  }
  private key(x:number,y:number):string{return Math.floor(x/this.cellSize)+":"+Math.floor(y/this.cellSize);}
  separate(grid:WorldGrid,unit:T,before:WorldPoint):void{
    if(!unit.moveTarget||dist(unit,before)<1e-6)return;
    const dx=unit.moveTarget.x-before.x,dy=unit.moveTarget.y-before.y,len=Math.hypot(dx,dy);
    if(len<5)return;
    const sx=-dy/len,sy=dx/len;
    let push=0;
    const cx=Math.floor(unit.x/this.cellSize),cy=Math.floor(unit.y/this.cellSize);
    for(let y=cy-1;y<=cy+1;y++)for(let x=cx-1;x<=cx+1;x++)
      for(const other of this.buckets.get(x+":"+y)??[]){
        if(other===unit)continue;
        const d=dist(unit,other);
        if(d>=14)continue;
        const lateral=(unit.x-other.x)*sx+(unit.y-other.y)*sy;
        push+=(Math.abs(lateral)<.01?(unit.id<other.id?-1:1):Math.sign(lateral))*(14-d)*.18;
      }
    push=clamp(push,-Math.min(2,dist(unit,before)*.45),Math.min(2,dist(unit,before)*.45));
    const next={x:unit.x+sx*push,y:unit.y+sy*push};
    if(Math.abs(push)>.05&&walkableSegment(grid,unit,next)&&walkableSegment(grid,next,unit.moveTarget)){
      unit.x=next.x;unit.y=next.y;
    }
  }
}

/** Repair invalid spawn or restored positions, never teleport a walking unit
 * through a valid obstacle. */
export function repairInvalidPosition(grid:WorldGrid,unit:WorldPoint,reserved?:Set<string>):boolean{
  if(worldToCell(grid,unit)?.walkable&&(!reserved||!reserved.has(pointKey(grid,unit)))){
    reserved?.add(pointKey(grid,unit));return true;
  }
  const point=destinationCandidates(grid,unit,10,reserved)[0];
  if(!point)return false;
  unit.x=point.x;unit.y=point.y;reserved?.add(pointKey(grid,point));return true;
}

/** One search for an entire set of accessible entrance cells, rather than a
 * separate expensive A* for each cell on an obstructed building perimeter. */
export function routeToAny(grid:WorldGrid,start:WorldPoint,goals:readonly WorldPoint[],maxVisited=18000):WorldPoint[]|null{
 if(!worldToCell(grid,start)?.walkable||!goals.length)return null;
 const candidates=goals.filter(p=>worldToCell(grid,p)?.walkable);
 if(!candidates.length)return null;
 for(const p of candidates){if(walkableSegment(grid,start,p))return dist(start,p)<1e-6?[]:[p];}
 const raw=findGridPath(grid,start,candidates[0]!,maxVisited,candidates);
 if(!raw)return null;if(!raw.length)return [];
 const tile=worldToCell(grid,start)!,center=worldPositionForCell(grid,tile.col,tile.row)!;
 const from=walkableSegment(grid,start,raw[0]!)?start:center;
 const route=smoothRoute(grid,from,raw);
 if(from===center&&dist(start,center)>1e-6)route.unshift(center);
 let previous=start;return route.every(p=>{const ok=walkableSegment(grid,previous,p);previous=p;return ok;})?route:null;
}
