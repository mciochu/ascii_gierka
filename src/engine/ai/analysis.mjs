import {foodTotal,MATCH_BUILDINGS} from "../game-definitions.ts";
import {storageFreeSlots,storageCommittedSlots} from "../logistics.ts";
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
 const outer=425,near=spatial.unitsNear(keep,outer).filter(e=>e.type!=="lord"&&visible(e)&&distance(e,keep)<=outer);
 near.sort(byDistance(lord));
 let level=0,target;
 for(const foe of near){
  const victim=world.byId.get(foe.attackTargetId);
  let rating=1;
  if(victim?.side===world.side.side&&victim.kind==="building")rating=isFort(victim)?3:2;
  if(buildings.some(b=>MATCH_BUILDINGS[b.type]?.production&&distance(foe,b)<120))rating=Math.max(rating,2);
  if(distance(foe,keep)<180)rating=Math.max(rating,4);
  if(victim===lord||distance(foe,lord)<110)rating=5;
  if(rating>level){level=rating;target=foe;}
 }
 return {level,foes:near,target};
}

export function analyzeEconomy(world,profile){
 const {side,stock,tick,buildings,state}=world;
 const economy=side.economy,sites=economy.worksites;
 const pending={},cargo={},buffer={},produced={};
 const add=(target,id,n)=>{target[id]=(target[id]??0)+n;};
 for(const site of sites){
  const recipe=PRODUCTION_RECIPES[site.productionType];
  if(recipe)add(produced,site.outputVariant??recipe.output.resource,(site.productionCycles??0)*recipe.output.amount);
  for(const item of site.pendingOutputs??(site.pendingOutput?[site.pendingOutput]:[]))add(pending,item.resource,item.amount);
  for(const [id,n] of Object.entries(site.inputBuffer??{}))add(buffer,id,n);
 }
 for(const v of economy.villagers)for(const item of v.cargo??[])add(cargo,item.resource,item.amount);
 const old=state.economySample,window=old?Math.max(1,(tick-old.tick)/10):0;
 const trend={},outputRate={},consumption={};
 for(const id of Object.keys(RESOURCE_DEFINITIONS)){
  trend[id]=window?(side.stock[id]-(old.stock[id]??0))/window:0;
  outputRate[id]=window?Math.max(0,((produced[id]??0)-(old.produced?.[id]??0))/window):0;
  consumption[id]=Math.max(0,outputRate[id]-trend[id]);
 }
 state.economySample={tick,stock:{...side.stock},produced};
 const food=foodTotal(stock),forecast=food+15*foodTotal(trend);
 const pressure=food<Math.max(16,side.population*2)||forecast<Math.max(12,side.population);
 const stores=economy.logistics.storages.map(s=>({store:s,building:buildings.find(b=>b.id===s.id),free:storageFreeSlots(s),committed:storageCommittedSlots(s)}));
 const idle=economy.villagers.filter(v=>v.status==="idle").length;
 const vacancies=sites.reduce((n,s)=>n+(s.enabled===false?0:Math.max(0,s.requiredWorkers-s.workerIds.length)),0);
 return {economy,sites,stores,idle,vacancies,reserve:profile.workers+vacancies,food,forecast,pressure,
  emergency:food<Math.max(4,side.population*.65),pending,cargo,buffer,trend,outputRate,consumption};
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
