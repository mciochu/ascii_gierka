import {foodTotal,MATCH_BUILDINGS} from "../game-definitions.ts";
import {storageFreeSlots,storageCommittedSlots,canStoreResource} from "../logistics.ts";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES} from "../economy-rules.ts";
import {isRangedUnit} from "../unit-ai.ts";

export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const byDistance=(origin)=>(a,b)=>distance(a,origin)-distance(b,origin)||a.y-b.y||a.x-b.x;
export const center=units=>({x:units.reduce((n,u)=>n+u.x,0)/units.length,y:units.reduce((n,u)=>n+u.y,0)/units.length});
export const isFort=b=>!!b.fortificationKind||["watchtower","tower-defense","tower-square","tower-round","towers","stairs"].includes(b.type);

export function analyzeWorld(ctx,state){
 const {side,grid,spatial,entities}=ctx;
 const own=entities.filter(e=>e.side===side.side),buildings=own.filter(e=>e.kind==="building");
 const units=own.filter(e=>e.kind==="unit"&&e.type!=="lord");
 const keep=buildings.find(b=>b.type==="keep"),lord=own.find(e=>e.type==="lord");
 const visible=e=>e.side!==side.side&&spatial.visibleTo(grid,e,keep?.team??lord?.team);
 const enemies=entities.filter(e=>e.kind==="building"&&visible(e));
 const lords=entities.filter(e=>e.type==="lord"&&visible(e)).sort(byDistance(keep??lord??{x:0,y:0}));
 const enemy=lords[0];
 return {...ctx,own,buildings,units,keep,lord,visible,enemies,enemy,byId:new Map(entities.map(e=>[e.id,e])),has:type=>buildings.some(b=>b.type===type),
  count:type=>buildings.filter(b=>b.type===type).length,state};
}

export function analyzeThreat(world){
 const {keep,lord,spatial,visible,buildings}=world;
 if(!keep||!lord)return {level:0,foes:[]};
 const outer=425,candidates=new Set();
 const collect=(anchor,radius)=>{
  for(const unit of spatial.unitsNear(anchor,radius)){
   if(distance(unit,anchor)<=radius&&visible(unit))candidates.add(unit);
  }
 };
 collect(keep,outer);
 if(distance(keep,lord)>outer-110)collect(lord,110);
 const producers=buildings.filter(b=>MATCH_BUILDINGS[b.type]?.production);
 for(const site of producers)if(distance(site,keep)>outer-120)collect(site,120);
 // Ranged attackers can target assets from outside their proximity zones.
 for(const unit of world.allUnits){
  const victim=unit.attackTargetId&&world.byId.get(unit.attackTargetId);
  if((victim===lord||victim?.kind==="building"&&victim.side===world.side.side)&&visible(unit))candidates.add(unit);
 }
 const near=[...candidates].sort(byDistance(lord));
 let level=0,target;
 for(const foe of near){
  const victim=world.byId.get(foe.attackTargetId);
  let rating=1;
  if(victim?.side===world.side.side&&victim.kind==="building")rating=isFort(victim)?3:2;
  if(producers.some(b=>distance(foe,b)<120))rating=Math.max(rating,2);
  if(distance(foe,keep)<180)rating=Math.max(rating,4);
  if(victim===lord||distance(foe,lord)<110)rating=5;
  if(rating>level){level=rating;target=foe;}
 }
 return {level,foes:near,target};
}

export function analyzeEconomy(world,profile){
 const {side,stock,tick,buildings,state}=world;
 const economy=side.economy,sites=economy.worksites;
 const pending={},cargo={},buffer={},produced={},cycles={};
 const old=state.economySample,window=old?Math.max(1,(tick-old.tick)/10):0;
 const add=(target,id,n)=>{target[id]=(target[id]??0)+n;};
 for(const site of sites){
  const recipe=PRODUCTION_RECIPES[site.productionType],done=site.productionCycles??0;
  if(recipe){
   cycles[site.id]=done;
   const before=old?.cycles?.[site.id]??done,delta=Math.max(0,done-before);
   add(produced,site.activeOutputVariant??site.outputVariant??recipe.output.resource,delta*recipe.output.amount);
   if(recipe.byproduct){
    const {resource,amount,everyCycles}=recipe.byproduct;
    add(produced,resource,Math.max(0,Math.floor(done/everyCycles)-Math.floor(before/everyCycles))*amount);
   }
  }
  for(const item of site.pendingOutputs??(site.pendingOutput?[site.pendingOutput]:[]))add(pending,item.resource,item.amount);
  for(const [id,n] of Object.entries(site.inputBuffer??{}))add(buffer,id,n);
 }
 for(const v of economy.villagers)if(v.logisticsTask!=="fetch-input")for(const item of v.cargo??[])add(cargo,item.resource,item.amount);
 const trend={},outputRate={},consumption={},shortages={};
 const stores=economy.logistics.storages.map(s=>({store:s,building:buildings.find(b=>b.id===s.id),free:storageFreeSlots(s),committed:storageCommittedSlots(s)}));
 for(const [id,resource] of Object.entries(RESOURCE_DEFINITIONS)){
  const net=window?(side.stock[id]-(old.stock[id]??0))/window:0;
  trend[id]=window?net*.35+(old.trend?.[id]??net)*.65:0;
  outputRate[id]=window?((produced[id]??0)/window)*.35+(old.outputRate?.[id]??0)*.65:0;
  consumption[id]=Math.max(0,outputRate[id]-trend[id]);
  const forecast=Math.max(0,stock[id]+trend[id]*25+(pending[id]??0)+(cargo[id]??0));
  const plants=sites.filter(s=>{const r=PRODUCTION_RECIPES[s.productionType];return r&&(id===(s.outputVariant??r.output.resource)||id===r.byproduct?.resource);});
  const targets=stores.filter(s=>s.store.type===resource.storage);
  const waiting=plants.map(s=>s.waitingReason??"").join(" ");
  const route=plants.length&&targets.length?Math.min(...plants.flatMap(plant=>targets.map(s=>distance(plant,s.store)))):0;
  const cause=!targets.length?"missing-storage":!targets.some(s=>canStoreResource(s.store,id,1))?"full-storage":
   !plants.length?"missing-production":plants.every(s=>s.workerIds.length<s.requiredWorkers)?"missing-workers":
   /Brak źródła/.test(waiting)?"source-depleted":/drogi/.test(waiting)?"route-blocked":/Oczekiwanie na wołu/.test(waiting)?"missing-ox":
   route>450?"long-transport":trend[id]<0?"consumption":"stable";
  shortages[id]={cause,forecast,route};
 }
 state.economySample={tick,stock:{...side.stock},produced,cycles,trend,outputRate};
 const food=foodTotal(stock),forecast=food+15*foodTotal(trend);
 const pressure=food<Math.max(16,side.population*2)||forecast<Math.max(12,side.population);
 const idle=economy.villagers.filter(v=>v.status==="idle").length;
 const vacancies=sites.reduce((n,s)=>n+(s.enabled===false?0:Math.max(0,s.requiredWorkers-s.workerIds.length)),0);
 return {economy,sites,stores,idle,vacancies,reserve:(state.workerReserve??profile.workers)+vacancies,food,forecast,pressure,
  emergency:food<Math.max(4,side.population*.65),pending,cargo,buffer,trend,outputRate,consumption,shortages};
}

export function armyRole(unit){
 if(["horse-archers","knights"].includes(unit.type))return "cavalry";
 if(unit.type==="crossbowmen")return "crossbow";
 if(isRangedUnit(unit)&&!["catapult","trebuchet"].includes(unit.type))return "archer";
 if(["swordsmen","pikemen","arab-swordsmen","black-monks"].includes(unit.type))return "heavy";
 if(["spearmen","slaves","macemen"].includes(unit.type))return "light";
 return "special";
}
export const strength=units=>units.reduce((n,u)=>n+Math.sqrt(Math.max(0,u.hp)*Math.max(1,u.attackDamage??10)),0);
