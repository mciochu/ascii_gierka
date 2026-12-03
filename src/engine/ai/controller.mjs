import {buildingCost,repairCost,recruitCost,shortageMessage,siegeCost} from "../action-costs.ts";
import {storageBuildCost} from "../logistics.ts";
import {analyzeEconomy,analyzeThreat,analyzeWorld} from "./analysis.mjs";
import {placementCandidates,expansionCandidates,planCastle} from "./construction.mjs";
import {planEconomy} from "./economy.mjs";
import {planMilitary} from "./military.mjs";
import {difficulties,profiles} from "./profiles.mjs";

const diagnostics=new WeakMap();
const actionKey=c=>[c.type,c.building,c.unit,c.resource,c.enabled,c.tax,c.ration].join(":");
const taskCost=(w,c)=>{
 if(c.type==="build")return buildingCost(c.building);
 if(c.type==="recruit")return recruitCost(c.unit);
 if(c.type==="construct-siege")return siegeCost(c.machine);
 const building=w.byId.get(c.building);
 if(c.type==="repair"&&building)return repairCost(building.type,building.hp,building.maxHp);
 if(c.type==="expand-storage"&&building)return storageBuildCost(building.type);
 return null;
};

function record(log,item){
 if(!log)return;
 log.recent.push(item);
 if(log.recent.length>60)log.recent.shift();
 log[item.ok?"accepted":"rejected"]++;
}

function runTasks(world,settings,log){
 const {state,tick}=world;
 let built=false,recruited=false,attempted=0;
 const active=state.tasks.filter(t=>["queued","blocked"].includes(t.status)&&t.ready<=tick);
 active.sort((a,b)=>b.priority-a.priority||a.id-b.id);
 for(const task of active){
  if(attempted>=settings.attempts)break;
  const c=task.command,construction=["build","expand-storage"].includes(c.type);
  if(construction&&built||c.type==="recruit"&&recruited)continue;
  const stock=world.availableStock(),price=taskCost(world,c)??task.cost;
  const shortage=price&&shortageMessage(price,stock);
  if(shortage){task.reason=shortage;task.status="blocked";task.ready=tick+settings.economy;continue;}
  if(task.workers&&world.side.economy.villagers.filter(v=>v.status==="idle").length<task.workers)continue;
  if(task.depends?.some(resource=>stock[resource]<=0))continue;
  const choices=c.type==="build"&&c.x===undefined?placementCandidates(world,c.building,settings.placement):
   c.type==="expand-storage"?expansionCandidates(world,c.building).slice(0,settings.placement):[null];
  let result={ok:false,reason:"Brak miejsca w strefie budowy."};
  attempted++;
  // Reuse a viable plan on later ticks. Skip to the next candidate within this attempt.
  for(const p of choices){
   result=world.execute(p?{...c,x:p.x,y:p.y}:c);
   if(result.ok)break;
  }
  task.attempts++;task.updated=tick;
  record(log,{tick,task:task.id,type:c.type,goal:state.goal,priority:task.priority,...result});
  if(result.ok){
   task.status="done";task.reason=undefined;
   built ||= construction;
   recruited ||= c.type==="recruit";
  }else{
   task.reason=result.reason;
   task.status=task.attempts>=task.maxAttempts?"failed":"blocked";
   task.ready=tick+settings.economy*task.attempts;
  }
 }
}

function collectTasks(world,settings,lanes,collect){
 const {state,tick}=world;
 const proposed=new Map();
 const offer=(command,priority,lane="economy",key=actionKey(command),options={})=>{
  const last=proposed.get(key);
  if(last&&last.priority>=priority)return;
  proposed.set(key,{command,priority,lane,key,cost:options.cost??taskCost(world,command)??{},depends:options.depends??[],workers:options.workers??0});
 };
 collect(offer);
 const prior=new Map(state.tasks.map(t=>[t.key,t]));
 const tasks=state.tasks.filter(t=>!lanes.includes(t.lane)||!proposed.has(t.key)&&tick-t.updated<280&&["done","failed"].includes(t.status));
 const newTasks=[...proposed.values()].sort((a,b)=>b.priority-a.priority).slice(0,56);
 for(const current of newTasks){
  const old=prior.get(current.key);
  if(old&&["queued","blocked"].includes(old.status)){
   tasks.push({...old,...current,benefit:current.priority});
  }else if(old?.status==="failed"&&tick-old.updated<settings.economy*old.maxAttempts*2){
   tasks.push(old);
  }else{
   tasks.push({id:++state.sequence,...current,benefit:current.priority,maxAttempts:settings.attempts,status:"queued",attempts:0,ready:tick,updated:tick});
  }
 }
 state.tasks=tasks.sort((a,b)=>Number(["done","failed"].includes(a.status))-Number(["done","failed"].includes(b.status))||b.priority-a.priority||b.updated-a.updated).slice(0,72);
}

function strategicGoal(w,profile){
 const {state,threat,units,side,enemy,tick}=w;
 if(threat.level>=3)return "defend";
 if(state.operations.raid)return "attack";
 if(enemy&&tick>180&&units.length>=Math.round(20-profile.personality.aggression*12)&&side.population>=8&&side.economy.popularity>=55)return "prepare";
 return "develop";
}

export function advanceSessionAI(ctx,state){
 const {tick,mode}=ctx,{next}=state;
 const due=Object.fromEntries(Object.entries(next).map(([m,t])=>[m,tick>=t]));
 if(!Object.values(due).some(Boolean))return;
 const profile=profiles[state.profile],settings=difficulties[state.difficulty];
 const world=analyzeWorld(ctx,state);
 const log=ctx.debug?diagnostics.get(state)??{recent:[],accepted:0,rejected:0,passes:{}}:undefined;
 if(log){
  diagnostics.set(state,log);
  for(const [key,value] of Object.entries(due))if(value)log.passes[key]=(log.passes[key]??0)+1;
 }
 for(const module of Object.keys(due))if(due[module])next[module]=tick+settings[module];
 const submit=(command,priority)=>{
  const result=ctx.execute(command);
  record(log,{tick,type:command.type,goal:state.goal,priority,...result});
  return result.ok;
 };
 if(mode==="battle-ai"){
  state.goal="battle";
  if(due.tactics)planMilitary({...world,submit},profile);
  return;
 }
 if(!world.keep){
  if(world.lord&&due.tactics){
   world.keep=world.lord;
   world.threat=analyzeThreat(world);
   state.threat=world.threat.level;
   state.goal="defend";
   planMilitary({...world,submit},profile);
  }
  return;
 }
 world.threat=analyzeThreat(world);
 const urgent=world.threat.level>=4&&world.threat.level>state.threat;
 if(due.threat||urgent)state.threat=world.threat.level;
 if(due.strategy||state.threat>=4)state.goal=strategicGoal(world,profile);
 if(!state.castleFront&&world.enemy)state.castleFront={x:world.enemy.x,y:world.enemy.y};
 if(due.tactics||urgent){
  let commands=0;
  planMilitary({...world,submit:(command,priority)=>{
   if(commands>=12)return false;
   commands++;
   return submit(command,priority);
  }},profile);
 }
 if(due.economy){
  const economy=analyzeEconomy(world,profile);
  if(log)log.economy={foodForecast:economy.forecast,availableWorkers:economy.idle,workerReserve:economy.reserve,production:economy.outputRate,
   consumption:economy.consumption,pending:economy.pending,cargo:economy.cargo,inputBuffers:economy.buffer,
   warehouses:economy.stores.map(s=>({id:s.store.id,type:s.store.type,free:s.free,committed:s.committed,moduleCount:s.store.moduleCount})),
   blockers:economy.sites.filter(s=>s.waitingReason).map(s=>({id:s.id,reason:s.waitingReason}))};
  collectTasks(world,settings,["economy","castle"],offer=>{
   planEconomy(world,economy,profile,offer);
   if(mode!=="ai-economy"&&(!economy.emergency||world.threat.level>=4))planCastle(world,offer,mode);
  });
  runTasks(world,settings,log);
 }
}

export function inspectAI(state){
 return state?structuredClone({profile:state.profile,version:state.version,difficulty:state.difficulty,goal:state.goal,threat:state.threat,
  operations:state.operations,tasks:state.tasks,schedule:state.next,diagnostics:diagnostics.get(state)}):undefined;
}
