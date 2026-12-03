/** Spatial platforms extend the existing fortress/garrison state. The authoritative
 * session owns every route; soldiers do not reserve or obstruct walkable cells. */
import type {GameEntity} from "./world.ts";
import {spatialBuildingGeometry,type Point3D,type BuildingPlatformSpec} from "./building-geometry.ts";
import {TILE_WIDTH,TILE_HEIGHT,worldToCell,tileAt,worldPositionForCell,type WorldPoint,type WorldGrid} from "./grid.ts";
import {advanceUnitRoute,unitMovementBudget,clearMovementOrder,installRoute,routeToExact,repairInvalidPosition,formationDestinations} from "./movement.ts";
import {canGarrisonClass} from "./special-buildings.ts";
import {resetCombatTarget} from "./battle.ts";

export type PlatformTravelPhase = "waiting"|"gate"|"enter"|"roof"|"exit-wait"|"exit"|"link";
export interface PlatformTravel {
  buildingId:string;
  phase:PlatformTravelPhase;
  destination?:Point3D;
  waitingPoint?:WorldPoint; // legacy save only
  route:Point3D[];
  links?:string[];
  access?:WorldPoint;
  supportId?:string;
  exitAfter?:boolean;
}
export interface BuildingPlatform {
  id:string;
  buildingId:string;
  owner:GameEntity["team"];
  height:number;
  cells:Point3D[];
  landing:Point3D;
  approach:Point3D;
  gate:Point3D;
}
export function platformSpec(building:Pick<GameEntity,"structureType"|"fortificationKind"|"footprintWidth"|"footprintHeight">):BuildingPlatformSpec|undefined{
  return spatialBuildingGeometry(building.structureType??building.fortificationKind,building.footprintWidth,building.footprintHeight)?.platforms[0];
}
const platformCache=new WeakMap<GameEntity,{key:string;platform:BuildingPlatform}>();
export function buildingPlatform(building:GameEntity):BuildingPlatform|undefined{
  const spec=platformSpec(building);if(!spec||building.health<=0)return;
  const key=[building.id,building.structureType,building.fortificationKind,building.x,building.y,building.footprintWidth,building.footprintHeight,building.team].join(":");
  const cached=platformCache.get(building);if(cached?.key===key)return cached.platform;
  const absolute=(p:Point3D):Point3D=>({x:building.x+p.x,y:building.y+p.y,z:p.z});
  const platform={id:building.id+":"+spec.id,buildingId:building.id,owner:building.team,height:spec.height,cells:spec.cells.map(absolute),landing:absolute(spec.entrance.landing),approach:absolute(spec.entrance.approach),gate:absolute(spec.entrance.gate)};
  platformCache.set(building,{key,platform});return platform;
}
const same=(a:WorldPoint,b:WorldPoint)=>Math.abs(a.x-b.x)<1e-6&&Math.abs(a.y-b.y)<1e-6;
const key=(p:WorldPoint)=>Math.floor(p.x/TILE_WIDTH)+":"+Math.floor(p.y/TILE_HEIGHT);
function nearest(cells:readonly Point3D[],p:WorldPoint):Point3D|undefined{
  return [...cells].sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y)||a.y-b.y||a.x-b.x)[0];
}
/** Small local grid of the elevated surface. Use the same A*, diagonal
 * clearance and route smoothing as ordinary terrain, without touching ground. */
const roofGridCache=new WeakMap<BuildingPlatform,ReturnType<typeof createRoofGrid>>();
function roofGrid(platform:BuildingPlatform,reserved:ReadonlySet<string>){
 if(reserved.size)return createRoofGrid(platform,reserved);
 let result=roofGridCache.get(platform);if(!result){result=createRoofGrid(platform,reserved);roofGridCache.set(platform,result);}return result;
}
function createRoofGrid(platform:BuildingPlatform,reserved:ReadonlySet<string>){
  const minCol=Math.min(...platform.cells.map(p=>Math.floor(p.x/TILE_WIDTH)));
  const minRow=Math.min(...platform.cells.map(p=>Math.floor(p.y/TILE_HEIGHT)));
  const columns=Math.max(...platform.cells.map(p=>Math.floor(p.x/TILE_WIDTH)))-minCol+1;
  const rows=Math.max(...platform.cells.map(p=>Math.floor(p.y/TILE_HEIGHT)))-minRow+1;
  const valid=new Set(platform.cells.map(key));
  const grid:WorldGrid={columns,rows,tileWidth:TILE_WIDTH,tileHeight:TILE_HEIGHT,heightStep:0,tiles:Array.from({length:columns*rows},(_,i)=>{
    const col=i%columns,row=Math.floor(i/columns),k=(col+minCol)+":"+(row+minRow);
    return {col,row,terrain:"sand",elevation:0,walkable:valid.has(k)&&!reserved.has(k),buildable:false};
  })};
  const origin={x:minCol*TILE_WIDTH,y:minRow*TILE_HEIGHT};
  return {grid,local:(p:WorldPoint)=>({x:p.x-origin.x,y:p.y-origin.y}),absolute:(p:WorldPoint):Point3D=>({x:p.x+origin.x,y:p.y+origin.y,z:platform.height})};
}
export function platformRoute(platform:BuildingPlatform,from:WorldPoint,to:Point3D,reserved:ReadonlySet<string>):Point3D[]|null{
  if(!platform.cells.length||to.z!==platform.height)return null;
  const surface=roofGrid(platform,reserved);
  const route=routeToExact(surface.grid,surface.local(from),surface.local(to));
  return route?.map(surface.absolute)??null;
}

function resetOrders(unit:GameEntity):void{
  clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;
  unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;unit.miningTargetId=undefined;unit.miningProgress=undefined;unit.miningTunnel=undefined;
  unit.crownRoute=undefined;unit.crownCrossing=undefined;unit.crownDestination=undefined;
  unit.garrisonEntryPoint=undefined;unit.garrisonExit=undefined;
}
function attach(unit:GameEntity,platform:BuildingPlatform,building:GameEntity):void{
 unit.platformId=platform.id;unit.garrisonId=building.id;unit.garrisonType=building.structureType??building.fortificationKind;unit.heightZ=platform.height;
}
function occupy(unit:GameEntity,platform:BuildingPlatform,building:GameEntity):void{
  attach(unit,platform,building);
  unit.garrisonTargetId=undefined;unit.platformTravel=undefined;unit.holdPosition=true;unit.stance="stand-ground";
}
/** Initial spawn only, never used for ordinary entry. */
export function spawnOnPlatform(unit:GameEntity,building:GameEntity,_entities:readonly GameEntity[]):boolean{
  const platform=buildingPlatform(building);if(!platform)return false;
  const target=nearest(platform.cells,building);
  if(!target)return false;
  unit.x=target.x;unit.y=target.y;occupy(unit,platform,building);return true;
}
const NO_UNIT_BLOCKERS:ReadonlySet<string>=new Set<string>();
// Platform graph: all supported structures share a single navigation adapter.
// Edges are explicit shared footprint sides; corners and gaps never connect.
// The keep has its own doorway and is not connected through its parapets.
type Node={building:GameEntity;platform:BuildingPlatform};
type PlatformNetwork={nodes:Map<string,Node>;edges:Map<string,Set<string>>};
const isWall=(b:GameEntity)=>["wall-high","wall-low"].includes(b.fortificationKind??b.structureType??"");
const isKeep=(b:GameEntity)=>b.structureType==="keep";
const distance=(a:WorldPoint,b:WorldPoint)=>Math.hypot(a.x-b.x,a.y-b.y);
const networkCache=new WeakMap<WorldGrid,PlatformNetwork>();
function network(grid:WorldGrid,entities:readonly GameEntity[]):PlatformNetwork{
 const nodes=new Map<string,Node>();
 for(const building of entities){if(building.kind!=="building")continue;const platform=buildingPlatform(building);if(platform)nodes.set(building.id,{building,platform});}
 const cached=networkCache.get(grid);
 if(cached&&cached.nodes.size===nodes.size&&[...nodes].every(([id,n])=>cached.nodes.get(id)?.platform===n.platform))return cached;
 const edges=new Map<string,Set<string>>(),cells=new Map<string,string>();
 for(const {building} of nodes.values()){
  edges.set(building.id,new Set());
  if(isKeep(building))continue;
  const w=building.footprintWidth??1,h=building.footprintHeight??1;
  const col=building.footprintCol??building.gridCol??Math.floor((building.x-w*grid.tileWidth/2)/grid.tileWidth+.00001);
  const row=building.footprintRow??building.gridRow??Math.floor((building.y-h*grid.tileHeight/2)/grid.tileHeight+.00001);
  for(let y=row;y<row+h;y++)for(let x=col;x<col+w;x++)cells.set(x+":"+y,building.id);
 }
 for(const [k,id] of cells){
  const [x,y]=k.split(":").map(Number);
  for(const [dx,dy] of [[1,0],[0,1]]){
   const other=cells.get((x+dx)+":"+(y+dy));if(!other||id===other||nodes.get(id)!.building.team!==nodes.get(other)!.building.team)continue;
   edges.get(id)!.add(other);edges.get(other)!.add(id);
  }
 }
 const result={nodes,edges};networkCache.set(grid,result);return result;
}
function paths(net:PlatformNetwork,start:string,team:GameEntity["team"]):{id:string;links:string[]}[]{
 if(!net.nodes.has(start))return [];
 const result=[{id:start,links:[] as string[]}],seen=new Set([start]);
 for(let i=0;i<result.length;i++)for(const id of [...(net.edges.get(result[i]!.id)??[])].sort()){
  const b=net.nodes.get(id)!.building;
  if(seen.has(id)||b.team!==team&&!isWall(b))continue;seen.add(id);result.push({id,links:[...result[i]!.links,id]});
 }
 return result;
}
type Portal={from:Point3D;to:Point3D};
const portalCache=new WeakMap<BuildingPlatform,WeakMap<BuildingPlatform,Portal>>();
function portal(a:BuildingPlatform,b:BuildingPlatform):Portal|undefined{
 let targets=portalCache.get(a);if(!targets){targets=new WeakMap();portalCache.set(a,targets);}
 const cached=targets.get(b);if(cached)return cached;
 let best:{from:Point3D;to:Point3D}|undefined,d=Infinity;
 for(const from of a.cells)for(const to of b.cells){const n=distance(from,to);if(n<d){best={from,to};d=n;}}
 if(best)targets.set(b,best);return best;
}
type Access={point:WorldPoint;supportId?:string};
function accessPoints(grid:WorldGrid,entities:readonly GameEntity[],unit:GameEntity,node:Node):Access[]{
 const {building:b,platform:p}=node;
 if(!isWall(b))return unit.team===b.team&&worldToCell(grid,p.approach)?.walkable?[{point:{x:p.approach.x,y:p.approach.y}}]:[];
 const supports=entities.filter(e=>e.health>0&&e.team===unit.team&&!e.siegeBuildRemaining&&
  (b.team===unit.team&&e.kind==="building"&&e.structureType==="stairs"&&distance(e,b)<=grid.tileWidth*1.1||
   e.kind==="unit"&&["laddermen","siege-tower"].includes(e.unitClass??"")&&distance(e,b)<=grid.tileWidth*2));
 const result:Access[]=[];
 for(const s of supports)if(s.kind==="building"&&worldToCell(grid,s)?.walkable)result.push({point:{x:s.x,y:s.y},supportId:s.id});
 if(unit.unitClass==="assassins"||supports.some(s=>s.kind==="unit")){
  const t=worldToCell(grid,b);
  if(t)for(const [dx,dy] of [[0,1],[-1,0],[1,0],[0,-1]])if(tileAt(grid,t.col+dx,t.row+dy)?.walkable){
   const point=worldPositionForCell(grid,t.col+dx,t.row+dy)!;
   result.push({point,supportId:unit.unitClass==="assassins"?undefined:supports.find(s=>s.kind==="unit")?.id});
  }
 }
 return result;
}
function accessStillValid(grid:WorldGrid,entities:readonly GameEntity[],unit:GameEntity,node:Node,t:PlatformTravel):boolean{
 const p=t.access??node.platform.approach;
 return accessPoints(grid,entities,unit,node).some(a=>same(a.point,p)&&a.supportId===t.supportId);
}
function setAccess(t:PlatformTravel,a:Access){t.access={...a.point};t.supportId=a.supportId;}
function currentGoal(net:PlatformNetwork,p:BuildingPlatform,t:PlatformTravel):Point3D|undefined{
 if(t.links?.length){
  const next=net.nodes.get(t.links[0]!);
  return next&&net.edges.get(p.buildingId)?.has(next.building.id)?portal(p,next.platform)?.from:undefined;
 }
 return t.exitAfter||t.phase==="exit"||t.phase==="exit-wait"?p.landing:t.destination;
}
function prepareRoof(net:PlatformNetwork,unit:GameEntity,p:BuildingPlatform,t:PlatformTravel):boolean{
 const goal=currentGoal(net,p,t);if(!goal)return false;
 const route=platformRoute(p,unit,goal,NO_UNIT_BLOCKERS);if(!route)return false;
 t.route=route;t.phase="roof";return true;
}
function normalizeOccupant(unit:GameEntity,node:Node):boolean{
 if(unit.platformId===node.platform.id)return true;
 if(unit.garrisonId!==node.building.id)return false;
 const point=nearest(node.platform.cells,unit);if(!point)return false;
 unit.x=point.x;unit.y=point.y;attach(unit,node.platform,node.building);return true;
}
/** A platform cell can hold any number of soldiers. Only geometry blocks routes. */
export function issuePlatformOrder(grid:WorldGrid,entities:GameEntity[],units:GameEntity[],building:GameEntity,desired?:WorldPoint):number{
 const net=network(grid,entities),node=net.nodes.get(building.id);if(!node)return 0;
 const {platform}=node;
 if(desired&&(!Number.isFinite(desired.x)||!Number.isFinite(desired.y)))return 0;
 const precise=desired&&{...desired,z:platform.height};
 const target=precise&&platform.cells.some(p=>key(p)===key(precise))?precise:nearest(platform.cells,desired??building);
 if(!target)return 0;
 const eligible=units.filter(u=>u.health>0&&canGarrisonClass(u.unitClass)&&u.unitClass!=="dogs"&&(u.team===building.team||isWall(building))&&u.platformTravel?.phase!=="link");
 const surface=roofGrid(platform,NO_UNIT_BLOCKERS),localUnits=eligible.map(unit=>({...surface.local(unit),id:unit.id,unit}));
 const assigned=eligible.length>1?formationDestinations(surface.grid,localUnits,surface.local(target)).map(s=>({unit:s.unit.unit,target:surface.absolute(s.point)})):eligible.map(unit=>({unit,target}));
 const pathsByTeam=new Map<GameEntity["team"],ReturnType<typeof paths>>();
 let accepted=0;
 for(const {unit,target} of assigned){
  let reversePaths=pathsByTeam.get(unit.team);if(!reversePaths){reversePaths=paths(net,building.id,unit.team);pathsByTeam.set(unit.team,reversePaths);}
  const from=unit.garrisonId&&net.nodes.get(unit.garrisonId);
  if(from){
   if(from.building.id===building.id&&!desired)continue;
   const candidate=reversePaths.find(p=>p.id===from.building.id);
   if(!candidate||!normalizeOccupant(unit,from))continue;
   const links=[building.id,...candidate.links].reverse().slice(1);
   const t:PlatformTravel={buildingId:from.building.id,phase:"roof",route:[],destination:target,links};
   if(!prepareRoof(net,unit,from.platform,t))continue;
   resetOrders(unit);unit.platformTravel=t;unit.garrisonTargetId=building.id;accepted++;continue;
  }
  if(unit.garrisonId||unit.garrisonExit||unit.garrisonTargetId&&!unit.platformTravel)continue;
  let chosen:{node:Node;access:Access;route:WorldPoint[];links:string[]}|undefined;
  for(const candidate of reversePaths){
   const entry=net.nodes.get(candidate.id)!;
   for(const access of accessPoints(grid,entities,unit,entry)){
    const route=routeToExact(grid,unit,access.point);if(!route)continue;
    chosen={node:entry,access,route,links:[building.id,...candidate.links].reverse().slice(1)};break;
   }
   if(chosen)break;
  }
  if(!chosen)continue;
  const t:PlatformTravel={buildingId:chosen.node.building.id,phase:"gate",route:[],destination:target,links:chosen.links};setAccess(t,chosen.access);
  resetOrders(unit);unit.platformTravel=t;unit.garrisonTargetId=building.id;installRoute(unit,chosen.route);accepted++;
 }
 return accepted;
}
export function requestPlatformExit(grid:WorldGrid,entities:GameEntity[],unit:GameEntity,building:GameEntity):boolean{
 const net=network(grid,entities),from=net.nodes.get(building.id);if(!from||unit.garrisonId!==building.id)return false;
 if(unit.platformTravel?.phase==="link")return false;
 if(unit.platformTravel?.exitAfter||["exit","exit-wait"].includes(unit.platformTravel?.phase??""))return true;
 const chosen=paths(net,building.id,unit.team).map(p=>({p,node:net.nodes.get(p.id)!})).map(x=>({...x,access:accessPoints(grid,entities,unit,x.node)[0]})).find(x=>x.access);
 if(!chosen?.access||!normalizeOccupant(unit,from))return false;
 const t:PlatformTravel={buildingId:building.id,phase:chosen.p.links.length?"roof":"exit-wait",route:[],links:chosen.p.links,exitAfter:true};setAccess(t,chosen.access);
 if(t.links?.length&&!prepareRoof(net,unit,from.platform,t))return false;
 resetOrders(unit);unit.platformTravel=t;unit.garrisonTargetId=chosen.node.building.id;return true;
}
function abortApproach(grid:WorldGrid,unit:GameEntity):void{
  unit.platformTravel=undefined;unit.garrisonTargetId=undefined;unit.heightZ=undefined;unit.platformId=undefined;
  unit.garrisonId=undefined;unit.garrisonType=undefined;clearMovementOrder(unit);repairInvalidPosition(grid,unit);
}
export function cancelPlatformOrder(grid:WorldGrid,unit:GameEntity):boolean{
  const t=unit.platformTravel;if(!t)return true;
  if(["waiting","gate"].includes(t.phase)){abortApproach(grid,unit);return true;}
  if(t.phase==="exit-wait"){unit.platformTravel=undefined;unit.garrisonTargetId=undefined;return true;}
  if(t.phase==="roof"||t.phase==="exit"){
    unit.platformTravel=undefined;unit.garrisonTargetId=undefined;return true;
  }
  // When crossing a reserved roof edge, finish it
  // before accepting another command, rather than snapping to another cell.
  return false;
}
function walkRoof(unit:GameEntity,platform:BuildingPlatform,route:Point3D[],reserved:ReadonlySet<string>,delta:number):boolean{
  const surface=roofGrid(platform,reserved);
  // Adapt the persisted platform waypoints to the shared movement integrator.
  // Never set the ground movement order fields while garrisoned.
  const cursor={...surface.local(unit),moveTarget:route[0]&&surface.local(route[0]),movementQueue:route.slice(1).map(surface.local)};
  const result=advanceUnitRoute(surface.grid,cursor,unitMovementBudget(unit,delta));
  const p=surface.absolute(cursor);unit.x=p.x;unit.y=p.y;
  route.splice(0,route.length,...(result!=="blocked"&&cursor.moveTarget?[cursor.moveTarget,...cursor.movementQueue].map(surface.absolute):[]));
  return result==="arrived";
}
/** Preserve the original keep-loss rule: occupants fall back to valid ground.
 * Cancel all platform orders atomically, repairing only invalid terrain positions. */
export function destroyPlatform(grid:WorldGrid,entities:GameEntity[],building:GameEntity):void{
  const affected=entities.filter(u=>u.kind==="unit"&&(u.platformTravel?.buildingId===building.id||u.garrisonId===building.id));
  for(const u of entities){if(u.kind!=="unit"||!u.platformTravel?.links?.includes(building.id)||affected.includes(u))continue;
   const from=entities.find(e=>e.id===u.garrisonId&&e.health>0),p=from&&buildingPlatform(from);
   if(p&&from){const at=nearest(p.cells,u);if(at){u.x=at.x;u.y=at.y;occupy(u,p,from);clearMovementOrder(u);continue;}}
   abortApproach(grid,u);
  }
  for(const u of affected){
    resetOrders(u);u.platformTravel=undefined;u.garrisonTargetId=undefined;u.heightZ=undefined;u.platformId=undefined;
    u.garrisonId=undefined;u.garrisonType=undefined;u.holdPosition=false;u.stance="defensive";
    if(!repairInvalidPosition(grid,u))u.health=0;
  }
}
/** Same movement integrator for every local deck. Transitions between decks
 * are explicit graph links and use a continuous XY/Z movement budget. */
export function advancePlatforms(grid:WorldGrid,entities:GameEntity[],delta:number,onMove?:(unit:GameEntity,building?:GameEntity)=>void):void{
 if(!entities.some(e=>e.platformTravel&&e.health>0))return;
 const net=network(grid,entities);
 for(const unit of entities){
  const t=unit.platformTravel;if(!t||unit.health<=0)continue;
  const node=net.nodes.get(t.buildingId);
  if(!node){abortApproach(grid,unit);continue;}
  const {building,platform:p}=node;
  if(t.phase==="waiting"){
   clearMovementOrder(unit);t.phase="gate";delete t.waitingPoint;
  }
  if(t.phase==="gate"){
   if(!accessStillValid(grid,entities,unit,node,t)){abortApproach(grid,unit);continue;}
   const point=t.access??p.approach;
   if(unit.moveTarget||unit.movementOrders?.length)continue;
   if(!same(unit,point)){
    const route=routeToExact(grid,unit,point);if(!route){abortApproach(grid,unit);continue;}installRoute(unit,route);continue;
   }
   unit.x=p.landing.x;unit.y=p.landing.y;attach(unit,p,building);
   t.destination??=nearest(p.cells,building);
   if(!prepareRoof(net,unit,p,t))occupy(unit,p,building);
   onMove?.(unit,building);continue;
  }
  if(t.phase==="link"){
   const next=net.nodes.get(t.links?.[0]??""),pair=next&&net.edges.get(building.id)?.has(next.building.id)?portal(p,next.platform):undefined;
   if(!next||!pair){const at=nearest(p.cells,unit)!;unit.x=at.x;unit.y=at.y;occupy(unit,p,building);continue;}
   const len=distance(pair.from,pair.to),remaining=distance(unit,pair.to),step=Math.min(remaining,unitMovementBudget(unit,delta));
   if(remaining>1e-8){unit.x+=(pair.to.x-unit.x)*step/remaining;unit.y+=(pair.to.y-unit.y)*step/remaining;}
   const ratio=len>1e-8?Math.min(1,distance(pair.from,unit)/len):1;
   unit.heightZ=p.height+(next.platform.height-p.height)*ratio;
   if(remaining<=step+1e-8){
    unit.x=pair.to.x;unit.y=pair.to.y;attach(unit,next.platform,next.building);t.buildingId=next.building.id;t.links!.shift();
    if(!prepareRoof(net,unit,next.platform,t))occupy(unit,next.platform,next.building);
   }
   onMove?.(unit,building);continue;
  }
  if(t.phase==="exit-wait"){
   if(!accessStillValid(grid,entities,unit,node,t)){occupy(unit,p,building);clearMovementOrder(unit);continue;}
   const route=platformRoute(p,unit,p.landing,NO_UNIT_BLOCKERS);if(!route)continue;
   t.route=route;t.phase="exit";
  }
  if(!["roof","exit"].includes(t.phase))continue;
  const goal=currentGoal(net,p,t);
  if(!goal){occupy(unit,p,building);continue;}
  if(!t.route.length&&!same(unit,goal)){
   const route=platformRoute(p,unit,goal,NO_UNIT_BLOCKERS);if(!route)continue;t.route=route;
  }
  if(walkRoof(unit,p,t.route,NO_UNIT_BLOCKERS,delta)){
   if(t.links?.length)t.phase="link";
   else if(t.phase==="exit"){
    if(!accessStillValid(grid,entities,unit,node,t)){occupy(unit,p,building);clearMovementOrder(unit);continue;}
    const point=t.access??p.approach;unit.x=point.x;unit.y=point.y;
    unit.platformTravel=undefined;unit.platformId=undefined;unit.heightZ=undefined;unit.garrisonId=undefined;unit.garrisonType=undefined;unit.garrisonTargetId=undefined;unit.holdPosition=false;
    if(unit.stance==="stand-ground")unit.stance="defensive";
   }else if(t.exitAfter)t.phase="exit-wait";
   else occupy(unit,p,building);
  }
  onMove?.(unit,building);
 }
}

/** Old v1 checkpoints could contain a soldier halfway up/down visible stairs.
 * Resolve only those obsolete routes, preserving the entity and its orders. */
export function migrateLegacyKeepTravel(grid:WorldGrid,entities:GameEntity[]):void{
  for(const u of entities){
    if(u.kind!=="unit")continue;
    const oldBuilding=entities.find(e=>e.id===(u.garrisonId??u.garrisonTargetId)&&platformSpec(e));
    const oldTarget=u.crownRoute?.at(-1),oldExit=u.garrisonExit,oldOrders=u.movementOrders?.map(p=>({...p})),oldPatrol=u.patrol;
    if(oldBuilding){
      const platform=buildingPlatform(oldBuilding);
      if(u.crownRoute!==undefined)u.crownRoute=undefined;if(u.crownCrossing!==undefined)u.crownCrossing=undefined;if(u.crownDestination!==undefined)u.crownDestination=undefined;if(u.garrisonEntryPoint!==undefined)u.garrisonEntryPoint=undefined;if(u.garrisonExit!==undefined)u.garrisonExit=undefined;
      if(platform&&u.garrisonId===oldBuilding.id&&!u.platformId&&!u.platformTravel){
        const target=nearest(platform.cells,u);
        if(target){u.x=target.x;u.y=target.y;resetOrders(u);occupy(u,platform,oldBuilding);
          const destination=oldTarget&&entities.find(e=>e.id===oldTarget);
          if(oldExit){if(requestPlatformExit(grid,entities,u,oldBuilding)&&oldOrders?.length){u.movementOrders=oldOrders;u.patrol=oldPatrol;}}
          else if(destination)issuePlatformOrder(grid,entities,[u],destination);
        }else abortApproach(grid,u);
      }else if(platform&&!u.garrisonId&&!u.platformTravel){
        u.garrisonTargetId=undefined;clearMovementOrder(u);issuePlatformOrder(grid,entities,[u],oldBuilding);
      }
    }
    const t=u.platformTravel;if(!t||!["enter","exit"].includes(t.phase))continue;
    const b=entities.find(e=>e.id===t.buildingId),p=b&&buildingPlatform(b);
    if(!b||!p)continue;
    if(t.phase==="exit"&&u.heightZ===p.height&&t.route.every(q=>q.z===p.height))continue;
    if(u.heightZ===p.height&&t.phase==="exit"){t.route=t.route.filter(q=>q.z===p.height);continue;}
    if(u.heightZ===p.height&&t.phase==="enter"){t.phase="roof";t.route=t.route.filter(q=>q.z===p.height);continue;}
    const target=nearest(p.cells,t.phase==="enter"?(t.destination??p.landing):p.landing);
    if(!target){abortApproach(grid,u);continue;}
    u.x=target.x;u.y=target.y;u.heightZ=p.height;
    if(t.phase==="enter")occupy(u,p,b);
    else {u.platformId=p.id;u.garrisonId=b.id;u.garrisonType=b.structureType;t.phase="exit-wait";t.route=[];}
  }
}
