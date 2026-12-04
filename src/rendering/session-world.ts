import {storageVisual,quarryStorageVisual,storageVisualKey} from "../engine/storage-visuals";
import {replaceVectorGeometry} from "../engine/vector-keep";
import type {StorageStack,StorageType} from "../engine/logistics";
import {referenceLocalCells} from "../engine/building-reference";
import {createKeepEntity,createCombatUnit,createFortification,createSpecialBuilding,createStorageBuilding,createProductionBuilding,createTownBuilding,createWatchtower,addBuildingFootprintOutline,applyArchitecturalVisual,type GameEntity,type WorldState,type TownBuildingType,type LogisticsBuildingType} from "../engine/world";
import {specialBuildingType} from "../engine/special-buildings";
import {releaseBuildingFootprint,reserveBuildingFootprint,reserveKeepCampfire} from "../engine/placement";
import {removeFortificationFromTile,setFortificationGate,type FortificationKind} from "../engine/fortifications";
import {worldToCell,type WorldGrid} from "../engine/grid";
import {MATCH_BUILDINGS,type MatchSnapshot,type MatchEntity} from "../engine/game-definitions";
import {setDepthDescriptor} from "../engine/depth-order";
import {Graphics,Matrix} from "pixi.js";
import {projectileVisualBasis,projectileGround,interpolateProjectileSamples,type ProjectileSample,type ProjectileKind} from "../engine/projectiles";
import {crenellationVisualVariant} from "../engine/building-models";

export class SessionWorld {
 readonly records=new Map<string,MatchEntity>();
 private views=new Map<string,GameEntity>();
 private goals=new Map<string,{x:number;y:number}>();
 private shots=new Map<string,{art:Graphics;current:ProjectileSample;goal:ProjectileSample;from:ProjectileSample;progress:number;fromProgress:number;goalProgress:number;time:number;interval:number}>();
 private lastShotSnapshotTime:number|undefined;
 private shotMatrix=new Matrix();
 private fortificationVariants=new Map<string,number>();
 private fortificationHasCrenels=new Map<string,boolean|undefined>();
 private storageKeys=new Map<string,string>();
 private storageGoods=new Map<string,StorageStack[]>();
 private inspectedStorageIds=new Set<string>();
 constructor(private world:WorldState){}
 find(id:string):GameEntity|undefined{return this.views.get(id);}
 setStorageInspection(ids:readonly string[]):void{
  const next=new Set(ids);if(next.size===this.inspectedStorageIds.size&&[...next].every(id=>this.inspectedStorageIds.has(id)))return;
  this.inspectedStorageIds=next;this.refreshStorageVisuals();
 }
 private refreshStorageVisuals():void{
  for(const [id,e] of this.views){
   const record=this.records.get(id),type=record?.type.replace(/-module$/,"") as StorageType|undefined;
   if(!record||!type||!["stockpile","granary","armory"].includes(type))continue;
   const goods=this.storageGoods.get(id)??[],inspect=this.inspectedStorageIds.has(id);
   const key=storageVisualKey(type,record.width??record.size,record.height??record.size,goods,inspect);
   if(this.storageKeys.get(id)===key)continue;
   this.storageKeys.set(id,key);
   const model=storageVisual(type,record.width??record.size,record.height??record.size,e,goods,inspect);
   e.visualGeometry=model;replaceVectorGeometry(e.group,model);this.world.updateEntityVisualElevation(e);
  }
 }
 private create(record:MatchEntity,self:number,crenellationVariant=0):GameEntity|undefined{
  const {id,x,y,type}=record,team=record.side===self?"player":"enemy",parent=this.world.layers.structures;
  const index=Number(id.slice(1));let e:GameEntity|null;
  const rule=MATCH_BUILDINGS[type];
  if(record.kind==="unit")e=createCombatUnit(this.world.layers.actors,id,type,x,y,team);
  else if(type==="keep")e=createKeepEntity(parent,id,x,y,team,record.width??record.size,record.height??record.size);
  else if(type==="watchtower")e=createWatchtower(parent,x,y,index,team);
  else if(/^(wall-|gate-)/.test(type)||["crenellations","moat-plan","moat","bridge","drawbridge"].includes(type)){
   const tile=worldToCell(this.world.grid,record);if(!tile)return;
   e=createFortification(parent,this.world.grid,id,type as FortificationKind,tile.col,tile.row);
   if(!e)return;
  }else if(specialBuildingType(type))e=createSpecialBuilding(parent,specialBuildingType(type)!,index,x,y,team);
  else if(record.storageParentId)e=createStorageBuilding(parent,type.replace(/-module$/,"") as import("../engine/logistics").StorageType,index,x,y,true,team);
  else if(rule?.storage)e=createStorageBuilding(parent,rule.storage,index,x,y,false,team);
  else if(rule?.production||type==="market"||type==="ox-tether")e=createProductionBuilding(parent,type as LogisticsBuildingType,index,x,y,team);
  else if(["hovel","chapel","church","cathedral","inn","good","bad","mercenary-camp"].includes(type))e=createTownBuilding(parent,type as TownBuildingType,index,x,y,team);
  else return;
  e.id=id;e.group.label=id;e.team=team;e.storageParentId=record.storageParentId;e.structureType=record.kind==="building"?type:undefined;e.health=record.hp;e.maxHealth=record.maxHp;
  if(record.type==="lord")e.lordSide=team;
  if(e.kind==="building"&&!e.fortificationKind){
   const width=record.width??record.size,height=record.height??record.size,g=this.world.grid;
   const col=Math.round(x/g.tileWidth-width/2),row=Math.round(y/g.tileHeight-height/2);
   const cells=record.footprintLayout?referenceLocalCells(record.footprintLayout).map(c=>({col:col+c.x,row:row+c.y})):Array.from({length:width*height},(_,i)=>({col:col+i%width,row:row+Math.floor(i/width)}));
   const placement={width,height,col,row,cells,center:{x,y},referenceId:record.footprintLayout};
   e.passable=rule?.passable;
   if(!reserveBuildingFootprint(g,e,placement)){e.group.destroy({children:true});return;}
   if(type==="keep"&&record.campfire)reserveKeepCampfire(g,e,Math.round(record.campfire.y/g.tileHeight)-1-row-height);
   addBuildingFootprintOutline(e,g,placement);
  }
  if(e.fortificationKind)applyArchitecturalVisual(e,1,1,crenellationVariant);
  this.world.updateEntityVisualElevation(e);return e;
 }
 reset(grid?:WorldGrid):void{
  for(const e of this.views.values())e.group.destroy({children:true});
  for(const shot of this.shots.values())shot.art.destroy({children:true});this.shots.clear();this.lastShotSnapshotTime=undefined;
  this.storageKeys.clear();this.storageGoods.clear();this.inspectedStorageIds.clear();this.views.clear();this.records.clear();this.goals.clear();this.fortificationVariants.clear();this.fortificationHasCrenels.clear();this.world.entities.splice(0);
  if(grid)this.world.grid.tiles=grid.tiles;
 }
 apply(snapshot:MatchSnapshot):boolean{
  const now=performance.now()/1000,interval=Math.max(.045,Math.min(.3,this.lastShotSnapshotTime===undefined?.1:now-this.lastShotSnapshotTime));
  this.lastShotSnapshotTime=now;
  const incoming=new Set((snapshot.projectiles??[]).map(p=>p.id));
  for(const [id,p] of this.shots)if(!incoming.has(id)){p.art.destroy({children:true});this.shots.delete(id);}
  for(const p of snapshot.projectiles??[]){
   const goal={x:p.x,y:p.y,z:p.worldZ??projectileGround(this.world.grid,p)+(p.heightZ??0),vx:p.vx??Math.cos(p.angle),vy:p.vy??Math.sin(p.angle),vz:p.vz??0};
   let shot=this.shots.get(p.id);
   const progress=p.progress??0;
   if(!shot){const art=drawProjectile(p.kind??"arrow",p.incendiary);this.world.layers.structures.addChild(art);shot={art,current:{...goal},goal,from:{...goal},progress,fromProgress:progress,goalProgress:progress,time:0,interval};this.shots.set(p.id,shot);}
   else if(snapshot.paused||progress<shot.progress){
    shot.current={...goal};shot.from={...goal};shot.goal=goal;shot.progress=shot.fromProgress=shot.goalProgress=progress;shot.time=interval;shot.interval=interval;
   }else if(p.progress===undefined||progress!==shot.goalProgress||Object.keys(goal).some(k=>goal[k as keyof ProjectileSample]!==shot!.goal[k as keyof ProjectileSample])){
    shot.from={...shot.current};shot.fromProgress=shot.progress;shot.goal=goal;shot.goalProgress=progress;shot.time=0;shot.interval=interval;
   }
  }
  const next=new Set(snapshot.entities.map(e=>e.id));let changed=false;
  const fortifications=new Map<string,MatchEntity>();
  for (const record of snapshot.entities) {
   if (!/^(wall-|gate-)|^crenellations$/.test(record.type)) continue;
   const cell=worldToCell(this.world.grid,record);
   if(cell)fortifications.set(cell.col+","+cell.row,record);
  }
  const walls=new Set(fortifications.keys());
  const visualVariant=(record:MatchEntity)=>{
   const cell=worldToCell(this.world.grid,record);
   if(!cell)return 0;
   if(record.type==="crenellations")return crenellationVisualVariant(cell.col,cell.row,walls);
   if(record.type!=="wall-high"&&record.type!=="wall-low")return 0;
   const directions=[[-1,0],[1,0],[0,-1],[0,1]] as const;
   let joined=0;
   directions.forEach(([dx,dy],i)=>{
    const other=fortifications.get((cell.col+dx)+","+(cell.row+dy));
    if(other?.type===record.type&&other.side===record.side&&worldToCell(this.world.grid,other)?.elevation===cell.elevation)joined|=1<<i;
   });
   const ratio=record.hp/record.maxHp;
   return joined|((ratio<=.3?2:ratio<=.65?1:0)<<4);
  };
  for(const [id,e] of this.views)if(!next.has(id)){
   if(e.fortificationKind)removeFortificationFromTile(this.world.grid,e);else if(e.kind==="building")releaseBuildingFootprint(this.world.grid,e);
   e.group.destroy({children:true});this.views.delete(id);this.storageKeys.delete(id);this.records.delete(id);this.goals.delete(id);this.fortificationVariants.delete(id);this.fortificationHasCrenels.delete(id);changed=true;
  }
  for(const record of [...snapshot.entities].sort((a,b)=>Number(["bridge","drawbridge"].includes(a.type))-Number(["bridge","drawbridge"].includes(b.type)))){
   let view=this.views.get(record.id);
   if(view&&this.records.get(record.id)?.type!==record.type){if(view.fortificationKind)removeFortificationFromTile(this.world.grid,view);else releaseBuildingFootprint(this.world.grid,view);view.group.destroy({children:true});this.views.delete(record.id);this.storageKeys.delete(record.id);view=undefined;changed=true;}
   if(!view){const variant=visualVariant(record);view=this.create(record,snapshot.self,variant);if(!view)continue;this.views.set(record.id,view);changed=true;}
   // Door transfers change platform in a single authoritative tick. Never
   // interpolate XY across a wall while already showing the new height.
   if(view.kind==="unit"&&view.platformId!==record.platformId&&(view.platformId||record.platformId)){view.x=record.x;view.y=record.y;}
   view.health=record.hp;view.maxHealth=record.maxHp;view.garrisonId=record.garrisonId;view.platformId=record.platformId;view.heightZ=record.heightZ;view.crenellated=record.crenellated;view.specialStock=record.specialStock;view.workProgress=record.workProgress;view.siegeBuildRemaining=record.siegeBuildRemaining;view.siegeJobId=record.siegeJobId;view.group.alpha=record.siegeBuildRemaining?0.55:1;
   if(view.fortificationKind&&record.gateOpen!==undefined&&view.gateOpen!==record.gateOpen){setFortificationGate(this.world.grid,view,record.gateOpen);applyArchitecturalVisual(view,1,1);this.world.updateEntityVisualElevation(view);changed=true;}
   this.records.set(record.id,record);this.goals.set(record.id,{x:record.x,y:record.y});
  }
  for(const record of fortifications.values()){
   const variant=visualVariant(record),view=this.views.get(record.id);
   if(view&&(this.fortificationVariants.get(record.id)!==variant||view.visualGeometry&&record.crenellated!==this.fortificationHasCrenels.get(record.id))){applyArchitecturalVisual(view,1,1,variant);this.fortificationVariants.set(record.id,variant);this.world.updateEntityVisualElevation(view);changed=true;}
  }
  this.storageGoods.clear();
  for(const s of snapshot.players[snapshot.self]?.economy?.storages??[])for(const stack of s.stacks??[]){const goods=this.storageGoods.get(stack.moduleId)??[];goods.push(stack);this.storageGoods.set(stack.moduleId,goods);}
  this.refreshStorageVisuals();
  for(const site of snapshot.players[snapshot.self]?.economy?.worksites??[])if(site.productionType==="quarry"){
   const e=this.views.get(site.id);if(!e)continue;
   const n=(site.pendingOutputs??[]).filter(o=>o.resource==="stone").reduce((sum,o)=>sum+o.amount,0),key="quarry:"+n;
   if(this.storageKeys.get(site.id)===key)continue;this.storageKeys.set(site.id,key);
   applyArchitecturalVisual(e,e.footprintWidth??6,e.footprintHeight??6);
   if(n>0&&e.visualGeometry){const model=quarryStorageVisual(e.visualGeometry,e,n);e.visualGeometry=model;replaceVectorGeometry(e.group,model);}
   this.world.updateEntityVisualElevation(e);
  }
  if(changed)this.world.entities.splice(0,this.world.entities.length,...this.views.values());
  return changed;
 }
 interpolate(dt:number,flat=false,quarter=0):void{
  const alpha=Math.min(1,dt*12);
  for(const shot of this.shots.values()){
   shot.time=Math.min(shot.interval,shot.time+dt);
   const t=shot.time/shot.interval,span=shot.goalProgress-shot.fromProgress;
   if(span>1e-8)shot.current=interpolateProjectileSamples(shot.from,shot.goal,span,t);
   else for(const k of ["x","y","z","vx","vy","vz"] as const)shot.current[k]=shot.from[k]+(shot.goal[k]-shot.from[k])*t;
   shot.progress=shot.fromProgress+span*t;
   const p=shot.current;
   const basis=projectileVisualBasis(p,flat,quarter);
   shot.art.setFromMatrix(this.shotMatrix.set(basis.a,basis.b,basis.c,basis.d,basis.x,basis.y));
   setDepthDescriptor(shot.art,{x:p.x,y:p.y,z:p.z,airborne:true});shot.art.zIndex=p.x+p.y;
  }
  for(const [id,e] of this.views){const goal=this.goals.get(id);if(!goal||e.kind!=="unit")continue;
   e.x+=(goal.x-e.x)*alpha;e.y+=(goal.y-e.y)*alpha;e.group.zIndex=e.x+e.y;
   this.world.updateEntityVisualElevation(e);
  }
 }
}

/** Small original vector silhouettes, pointing along +X in screen space. */
function drawProjectile(kind:ProjectileKind,incendiary:boolean):Graphics{
 const a=new Graphics();a.label="projectile:"+kind;a.eventMode="none";
 if(kind==="arrow"||kind==="bolt"){
  const l=kind==="bolt"?6:10;
  a.moveTo(-l,0).lineTo(l,0).stroke({color:0x362b20,width:2});
  a.moveTo(-l,0).lineTo(l-2,0).stroke({color:0xc9ae7b,width:.85});
  a.poly([l+1,0,l-3,-1.7,l-3,1.7]).fill(0xe5dfcf);
  a.poly([-l,0,-l-2,-2.3,-l+3,-1,-l+3,1,-l-2,2.3]).fill(0xd0c3a9);
  if(incendiary)a.poly([l+3,0,l-1,-3,l-6,-1,l-3,0,l-6,2,l-1,3]).fill(0xff9647).poly([l+2,0,l-1,-1.3,l-3,0,l-1,1.3]).fill(0xffe6a1);
 }else if(kind==="fire-pot"){
  a.circle(0,0,3.8).fill(0x9b5734).stroke({color:0x3e2e22,width:.8});
  a.poly([-2,-2,-5,-5,-4,0,-7,3,-1,3,2,0]).fill(0xf49b45);
  a.circle(-1,0,1.5).fill(0xffe6a1);
 }else{
  const r=kind==="sling-stone"?2.1:kind==="catapult-stone"?5:7;
  a.poly([-r,-r*.2,-r*.4,-r,r*.55,-r*.8,r,r*.15,r*.2,r,-r*.7,r*.65]).fill(0x9c9788).stroke({color:0x4c4940,width:.75});
  a.poly([-r*.4,-r,r*.55,-r*.8,r*.1,0,-r*.65,r*.2]).fill(0xc5c0b0);
 }
 return a;
}
