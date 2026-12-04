import {worldToCell,rotateMapVector,ISO_PROJECTION,viewportToWorld,type WorldGrid} from "./grid.ts";
import {crownProfile} from "./special-buildings.ts";
export interface ProjectilePoint { x: number; y: number; }

export interface ProjectileFlight {
  elapsed: number;
  duration: number;
}

/** Advance a visual projectile; returns normalized travel progress. */
export function advanceProjectile(flight: ProjectileFlight, deltaSeconds: number): number {
  const delta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  const duration = Number.isFinite(flight.duration) ? Math.max(0.001, flight.duration) : 0.001;
  flight.elapsed = Math.min(duration, Math.max(0, flight.elapsed) + delta);
  return flight.elapsed / duration;
}

/** Interpolate a projectile from its launch point to the target's current position. */
export function projectilePointAt(start: ProjectilePoint, target: ProjectilePoint, progress: number): ProjectilePoint {
  const amount = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return {
    x: start.x + (target.x - start.x) * amount,
    y: start.y + (target.y - start.y) * amount
  };
}

export function projectileDuration(distance: number, speed: number): number {
  const safeDistance = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  const safeSpeed = Number.isFinite(speed) ? Math.max(1, speed) : 1;
  return Math.max(0.12, Math.min(1.2, safeDistance / safeSpeed));
}

export type ProjectileKind="arrow"|"bolt"|"sling-stone"|"fire-pot"|"catapult-stone"|"trebuchet-stone";
export interface SpatialProjectilePoint extends ProjectilePoint {z:number}
export interface ProjectileSample extends SpatialProjectilePoint {vx:number;vy:number;vz:number}
export interface ProjectileActor extends ProjectilePoint {
 kind:string;unitClass?:string;heightZ?:number;garrisonId?:string;garrisonType?:string;
 footprintCol?:number;footprintRow?:number;footprintWidth?:number;footprintHeight?:number;
}
const PROFILES={
 arrow:{speed:680,arc:.22,min:12,max:125,release:16},
 bolt:{speed:520,arc:.075,min:5,max:48,release:14},
 "sling-stone":{speed:460,arc:.19,min:8,max:70,release:16},
 "fire-pot":{speed:350,arc:.25,min:9,max:55,release:15},
 "catapult-stone":{speed:250,arc:.26,min:18,max:180,release:24},
 "trebuchet-stone":{speed:250,arc:.36,min:24,max:270,release:36}
} as const;
export function projectileKind(unitClass?:string):ProjectileKind{
 switch(unitClass){
  case "crossbowmen":return "bolt";
  case "slingers":return "sling-stone";
  case "fire-throwers":return "fire-pot";
  case "catapult":return "catapult-stone";
  case "trebuchet":return "trebuchet-stone";
  default:return "arrow";
 }
}
export function projectileSpeed(kind:ProjectileKind,incendiary=false):number{return incendiary?350:PROFILES[kind].speed;}
export function projectileGround(grid:WorldGrid,p:ProjectilePoint):number{return Math.max(0,worldToCell(grid,p)?.elevation??0)*grid.heightStep;}
function actorHeight(grid:WorldGrid,e:ProjectileActor):number{
 const tile=worldToCell(grid,e),id=tile?.structureId??tile?.fortificationId;
 const deck=e.garrisonId&&id===e.garrisonId&&tile?.structureHeight?tile.structureHeight:undefined;
 return projectileGround(grid,e)+(e.heightZ??deck??(e.garrisonId?crownProfile(e.garrisonType).height*grid.heightStep:0));
}
export function projectileLaunchPoint(grid:WorldGrid,unit:ProjectileActor,kind=projectileKind(unit.unitClass)):SpatialProjectilePoint{
 return {x:unit.x,y:unit.y,z:actorHeight(grid,unit)+PROFILES[kind].release+(unit.unitClass==="horse-archers"?9:0)};
}
export function projectileImpactPoint(grid:WorldGrid,source:ProjectilePoint,target:ProjectileActor):SpatialProjectilePoint{
 if(target.kind==="building"&&target.footprintCol!==undefined&&target.footprintRow!==undefined){
  const l=target.footprintCol*grid.tileWidth,r=l+(target.footprintWidth??1)*grid.tileWidth;
  const t=target.footprintRow*grid.tileHeight,b=t+(target.footprintHeight??1)*grid.tileHeight;
  const p={x:Math.max(l+.01,Math.min(r-.01,source.x)),y:Math.max(t+.01,Math.min(b-.01,source.y))};
  const height=worldToCell(grid,p)?.structureHeight??0;
  return {...p,z:projectileGround(grid,p)+(height>0?height*.65:10)};
 }
 return {x:target.x,y:target.y,z:actorHeight(grid,target)+(target.unitClass==="horse-archers"||target.unitClass==="knights"?17:10)};
}
/** Arc is the height above the straight line at half flight. All distances use
 * the same world units as roofs, walls and terrain, not screen pixels. */
export function projectileArc(kind:ProjectileKind,start:SpatialProjectilePoint,end:SpatialProjectilePoint):number{
 const p=PROFILES[kind],distance=Math.hypot(end.x-start.x,end.y-start.y);
 return Math.max(p.min,Math.min(p.max,distance*p.arc),Math.abs(end.z-start.z)*.32);
}
/** A downward shot must leave the entire supporting deck before falling
 * below it. Only the launch support is allowed to raise the selected arc;
 * unrelated walls still block the trajectory. Ground shots avoid this scan. */
export function projectileFlightArc(grid:WorldGrid,kind:ProjectileKind,start:SpatialProjectilePoint,end:SpatialProjectilePoint):number{
 let arc=projectileArc(kind,start,end);
 const origin=worldToCell(grid,start),id=origin?.structureId??origin?.fortificationId;
 if(!id||!origin?.structureHeight||start.z<projectileGround(grid,start)+origin.structureHeight||end.z>=start.z)return arc;
 const dx=end.x-start.x,dy=end.y-start.y;
 if(Math.hypot(dx,dy)<1e-8)return arc;
 // Traverse cell boundaries exactly; a sample just before the edge must
 // not miss the last few world units of roof.
 let t=0;
 const limit=grid.columns+grid.rows+2;
 for(let i=0;i<limit&&t<1;i++){
  const point=projectilePointAt(start,end,Math.min(1,t+1e-9)),tile=worldToCell(grid,point);
  if(!tile||(tile.structureId??tile.fortificationId)!==id)break;
  const tx=dx===0?Infinity:((tile.col+(dx>0?1:0))*grid.tileWidth-start.x)/dx;
  const ty=dy===0?Infinity:((tile.row+(dy>0?1:0))*grid.tileHeight-start.y)/dy;
  const exit=Math.min(1,tx,ty);
  const roof=projectileGround(grid,point)+(tile.structureHeight??0);
  for(const u of [t,exit])if(u>1e-8&&u<1-1e-8)arc=Math.max(arc,(roof+1-start.z-(end.z-start.z)*u)/(4*u*(1-u)));
  if(exit<=t+1e-10)break;t=exit;
 }
 return arc;
}
export function ballisticPointAt(start:SpatialProjectilePoint,end:SpatialProjectilePoint,arc:number,progress:number):ProjectileSample{
 const t=Math.max(0,Math.min(1,Number.isFinite(progress)?progress:0)),vx=end.x-start.x,vy=end.y-start.y,dz=end.z-start.z;
 return {x:start.x+vx*t,y:start.y+vy*t,z:start.z+dz*t+4*arc*t*(1-t),vx,vy,vz:dz+4*arc*(1-2*t)};
}
export function projectileSample(grid:WorldGrid,flight:ProjectileFlight&{start:ProjectilePoint&{z?:number};kind?:ProjectileKind;spatial?:true},target:ProjectileActor,progress=flight.elapsed/flight.duration):ProjectileSample{
 const kind=flight.kind??"arrow";
 // Legacy checkpoints stored platform-relative launch heights.
 const start={...flight.start,z:flight.spatial?(flight.start.z??0):projectileGround(grid,flight.start)+(flight.start.z??0)+PROFILES[kind].release};
 const end=projectileImpactPoint(grid,start,target);
 return ballisticPointAt(start,end,projectileFlightArc(grid,kind,start,end),progress);
}
/** Screen-aligned vector art in the inverse camera plane. The direction is
 * the projected tangent, not the horizontal map bearing. */
export function projectileVisualBasis(p:ProjectileSample,flat:boolean,quarter:number){
 const v=rotateMapVector(p.vx,p.vy,quarter);
 const sx=flat?v.x:(v.x-v.y)*ISO_PROJECTION.xAxis;
 const sy=flat?v.y:(v.x+v.y)*ISO_PROJECTION.yAxis-p.vz;
 const length=Math.hypot(sx,sy);
 const ux=length>1e-8?sx/length:1,uy=length>1e-8?sy/length:0;
 const camera={position:{x:0,y:0},pivot:{x:0,y:0},zoom:1,flat,quarter};
 const a=viewportToWorld({x:ux,y:uy},camera),b=viewportToWorld({x:-uy,y:ux},camera);
 const lift=flat?{x:0,y:0}:rotateMapVector(p.z/(2*ISO_PROJECTION.yAxis),p.z/(2*ISO_PROJECTION.yAxis),-quarter);
 return {x:p.x-lift.x,y:p.y-lift.y,a:a.x,b:a.y,c:b.x,d:b.y};
}

/** Interpolate two authoritative ballistic samples in normalized flight time.
 * For a fixed target this Hermite segment reproduces the exact parabola,
 * including its derivative, even at low network snapshot frequencies.
 * For moving targets, the rendered arrow follows the tangent of the actual
 * visual segment rather than a separately smoothed bearing. */
export function interpolateProjectileSamples(a:ProjectileSample,b:ProjectileSample,span:number,amount:number):ProjectileSample{
 const t=Math.max(0,Math.min(1,amount));
 if(!(span>1e-8)||t===1)return {...b};
 if(t===0)return {...a};
 const t2=t*t,t3=t2*t;
 const h00=2*t3-3*t2+1,h10=t3-2*t2+t,h01=-2*t3+3*t2,h11=t3-t2;
 const dh00=6*t2-6*t,dh10=3*t2-4*t+1,dh01=-dh00,dh11=3*t2-2*t;
 const axis=(x:number,y:number,u:number,v:number)=>{
  const m=u*span,n=v*span;
  return {p:h00*x+h10*m+h01*y+h11*n,v:(dh00*x+dh10*m+dh01*y+dh11*n)/span};
 };
 const x=axis(a.x,b.x,a.vx,b.vx),y=axis(a.y,b.y,a.vy,b.vy),z=axis(a.z,b.z,a.vz,b.vz);
 return {x:x.p,y:y.p,z:z.p,vx:x.v,vy:y.v,vz:z.v};
}
