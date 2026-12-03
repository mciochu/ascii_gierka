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
    if(unit.movementRetry>0)return "blocked";
    const desired=unit.movementOrders[0]!,goal={x:clamp(desired.x,1,grid.columns*grid.tileWidth-1),y:clamp(desired.y,1,grid.rows*grid.tileHeight-1)};
    // Straight-line walking is cheap and must not consume the expensive A* budget.
    // A large group on open ground starts together instead of four units per tick.
    const direct=walkableSegment(grid,unit,goal);
    if(!direct&&!allowPlan())return "blocked";
    const route=direct?(dist(unit,goal)<1e-6?[]:[goal]):planMovementRoute(grid,unit,desired, Math.min(60000,18000+6000*(unit.movementFailures??0)));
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
export interface Formation {
 shape:"square"|"line"|"column"|"dispersed"|"defensive";
 face:WorldPoint;
}

export function formationDestinations<T extends WorldPoint>(grid:WorldGrid,units:readonly T[],target:WorldPoint,formation?:Formation,role:(unit:T)=>number=()=>0):{unit:T;point:WorldPoint}[]{
 if(!units.length||!Number.isFinite(target.x)||!Number.isFinite(target.y)||!grid.columns||!grid.rows)return [];
 if(units.length===1){const point=destinationCandidates(grid,target,8)[0];return point?[{unit:units[0]!,point}]:[];}
 const n=units.length,span=Math.ceil(Math.sqrt(n));
 const dx=(formation?.face.x??target.x)-target.x,dy=(formation?.face.y??target.y)-target.y;
 const horizontal=Math.abs(dx)>=Math.abs(dy);
 const depth=formation?.shape==="defensive"?Math.max(2,Math.ceil(span*.65)):formation?.shape==="line"?Math.max(2,Math.ceil(span*.45)):formation?.shape==="column"?span*2:span;
 const width=formation?.shape==="line"||formation?.shape==="column"||formation?.shape==="defensive"?(horizontal?depth:Math.ceil(n/depth)):span;
 const cols=Math.min(grid.columns,width),rows=Math.min(grid.rows,Math.ceil(n/cols));
 const spread=formation?.shape==="dispersed"?2:1;
 const wanted=Math.min(grid.columns*grid.rows,spread===1?n:n*4);
 const extentX=Math.min(grid.columns,cols*spread),extentY=Math.min(grid.rows,rows*spread);
 const col=clamp(Math.floor(target.x/grid.tileWidth),0,grid.columns-1),row=clamp(Math.floor(target.y/grid.tileHeight),0,grid.rows-1);
 const align=(coordinate:number,tile:number,extent:number,at:number,direction:number)=>formation
  ?Math.floor(coordinate/tile-extent/2+.5-(direction<0?1e-8:0))
  :at-Math.floor((extent-1)/2);
 const left=clamp(align(target.x,grid.tileWidth,extentX,col,dx),0,grid.columns-extentX);
 const top=clamp(align(target.y,grid.tileHeight,extentY,row,dy),0,grid.rows-extentY);
 const cx=left+(extentX-1)/2,cy=top+(extentY-1)/2;
 // Start on the clicked cell, or its nearest walkable neighbour. A compact
 // connected flood fills the rectangle first, then expands around obstacles.
 // Thus a formation never assigns a destination on the opposite side of a
 // sealed wall just because it falls inside the desired square.
 type Cell={col:number;row:number};
 let seed:Cell|undefined;
 for(let r=0;r<(formation?Math.min(16,Math.max(grid.columns,grid.rows)):Math.max(grid.columns,grid.rows))&&!seed;r++){
  const candidates:Cell[]=[];
  const add=(x:number,y:number)=>{if(tileAt(grid,x,y)?.walkable)candidates.push({col:x,row:y});};
  if(!r)add(col,row);
  else{
   for(let x=Math.max(0,col-r);x<=Math.min(grid.columns-1,col+r);x++){add(x,row-r);add(x,row+r);}
   for(let y=Math.max(0,row-r+1);y<=Math.min(grid.rows-1,row+r-1);y++){add(col-r,y);add(col+r,y);}
  }
  candidates.sort((a,b)=>(a.col-col)**2+(a.row-row)**2-((b.col-col)**2+(b.row-row)**2)||a.row-b.row||a.col-b.col);
  seed=candidates[0];
 }
 if(!seed)return [];
 const ring=(p:Cell)=>Math.max(0,left-p.col,p.col-(left+extentX-1),top-p.row,p.row-(top+extentY-1));
 const compare=(a:Cell,b:Cell)=>ring(a)-ring(b)||((a.col-cx)**2+(a.row-cy)**2)-((b.col-cx)**2+(b.row-cy)**2)||a.row-b.row||a.col-b.col;
 const heap:Cell[]=[],seen=new Set<number>(),slots:WorldPoint[]=[];
 const push=(p:Cell)=>{
  const key=p.row*grid.columns+p.col;if(seen.has(key)||!tileAt(grid,p.col,p.row)?.walkable)return;
  seen.add(key);let i=heap.length;heap.push(p);
  while(i>0){const parent=(i-1)>>1;if(compare(heap[parent]!,p)<=0)break;heap[i]=heap[parent]!;i=parent;}heap[i]=p;
 };
 const pop=()=>{const first=heap[0]!,last=heap.pop()!;if(heap.length){let i=0;while(i*2+1<heap.length){let child=i*2+1;if(child+1<heap.length&&compare(heap[child+1]!,heap[child]!)<0)child++;if(compare(last,heap[child]!)<=0)break;heap[i]=heap[child]!;i=child;}heap[i]=last;}return first;};
 push(seed);
 while(heap.length&&slots.length<wanted){
  const p=pop();slots.push(worldPositionForCell(grid,p.col,p.row)!);
  for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const x=p.col+dx,y=p.row+dy;if(x>=0&&y>=0&&x<grid.columns&&y<grid.rows)push({col:x,row:y});}
 }
 if(!slots.length)return [];
 // Ground and elevated surfaces use the same assignment. Sort by rows then
 // columns to preserve spatial order, with stable IDs for coincident soldiers.
 const stable=(u:T)=>String((u as T&{id?:string}).id??"");
 const origin=(u:T)=>(u as T&{combatOrder?:number}).combatOrder??0;
 const front=(p:WorldPoint)=>dx*p.x+dy*p.y;
 const spatial=(a:WorldPoint,b:WorldPoint)=>a.y-b.y||a.x-b.x;
 const preferred=spread===1?slots:slots.filter(p=>(Math.floor(p.x/grid.tileWidth)-col)%2===0&&(Math.floor(p.y/grid.tileHeight)-row)%2===0);
 const preferredSet=new Set(preferred);
 const selected=preferred.length>=n?preferred.slice(0,n):[...preferred,...slots.filter(p=>!preferredSet.has(p))].slice(0,n);
 const ordered=[...units].sort((a,b)=>(formation?role(a)-role(b)||front(b)-front(a):0)||spatial(a,b)||(formation?origin(a)-origin(b):0)||(stable(a)<stable(b)?-1:stable(a)>stable(b)?1:0));
 const points=selected.sort((a,b)=>(formation?front(b)-front(a):0)||spatial(a,b));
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
