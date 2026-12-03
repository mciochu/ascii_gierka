import {buildingCost,repairCost,recruitCost,shortageMessage,siegeCost} from "../action-costs.ts";
import {MATCH_BUILDINGS} from "../game-definitions.ts";
import {marketQuote} from "../economy-rules.ts";
import {storageBuildCost} from "../logistics.ts";
import {analyzeEconomy,analyzeThreat,analyzeWorld} from "./analysis.mjs";
import {placementCandidates,expansionCandidates,planCastle,preservesRoutes} from "./construction.mjs";
import {planEconomy} from "./economy.mjs";
import {planMilitary} from "./military.mjs";
import {difficulties,profiles} from "./profiles.mjs";

const diagnostics=new WeakMap();
const actionKey=c=>[c.type,c.building,c.unit,c.resource,c.enabled,c.tax,c.ration].join(":");
const taskCost=(w,c)=>{
 if(c.type==="trade")return c.direction==="buy"?{gold:marketQuote(c.resource,c.quantity,"buy")}:{[c.resource]:c.quantity};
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

function measure(log,name,work){
 if(!log)return work();
 const start=performance.now();
 try{return work();}
 finally{
  const time=performance.now()-start, sample=log.timings[name]??={calls:0,totalMs:0,maxMs:0};
  sample.calls++;sample.totalMs+=time;sample.maxMs=Math.max(sample.maxMs,time);
 }
}

function updateRunningTasks(world){
 for(const task of world.state.tasks.filter(t=>t.status==="running")){
  const {command:c}=task;
  const machine=c.type==="construct-siege"?world.units.find(u=>u.id===task.resultId||u.siegeEngineerIds?.includes(c.engineer)):undefined;
  if(machine)task.resultId=machine.id;
  const complete=c.type==="construct-siege"?machine&&!machine.siegeBuildRemaining:world.byId.get(c.building)?.type===(c.mode==="dig"?"moat":undefined);
  const failed=c.type==="moat"&&!world.byId.has(c.building)&&c.mode==="dig"||
   c.type==="construct-siege"&&!machine&&!world.byId.get(c.engineer)?.siegeJobId;
  if(complete||failed||world.tick-task.updated>600){
   task.status=complete?"done":"failed";
   task.reason=complete?undefined:failed?"Przerwane prace.":"Przekroczono czas wykonania.";
   task.updated=world.tick;
  }
 }
}

function runTasks(world,settings,log){
 const {state,tick}=world;
 let built=false,recruited=false,attempted=0;
 const active=state.tasks.filter(t=>["queued","blocked"].includes(t.status)&&!t.deferred&&t.ready<=tick);
 active.sort((a,b)=>b.priority-a.priority||b.benefit-a.benefit||a.id-b.id);
 for(const task of active){
  if(attempted>=settings.attempts)break;
  const c=task.command,construction=["build","expand-storage"].includes(c.type);
  if(construction&&built||c.type==="recruit"&&recruited)continue;
  const stock=world.availableStock(),price=taskCost(world,c)??task.cost;
  const shortage=price&&shortageMessage(price,stock);
  if(shortage){task.reason=shortage;task.status="blocked";task.ready=tick+settings.economy;continue;}
  if(task.workers&&world.side.economy.villagers.filter(v=>v.status==="idle").length<task.workers){
   task.status="blocked";task.reason="Brak wolnych pracowników.";continue;
  }
  const dependency=task.depends?.find(resource=>stock[resource]<=0);
  if(dependency){task.status="blocked";task.reason="Brak dostawy: "+dependency;continue;}
  const choices=c.type==="build"&&c.x===undefined?placementCandidates(world,c.building,settings.placement):
   c.type==="expand-storage"?expansionCandidates(world,c.building).slice(0,settings.placement):[null];
  let result={ok:false,reason:"Brak miejsca w strefie budowy."};
  attempted++;
  // Reuse a viable plan on later ticks. Skip to the next candidate within this attempt.
  for(const p of choices){
   const command=p?{...c,x:p.x,y:p.y}:c;
   if(construction&&!preservesRoutes(world,command)){
    result={ok:false,reason:"Budowa odcięłaby drogę do osady lub zasobów."};continue;
   }
   result=world.execute(command);
   if(p)task.lastPlacement={x:p.x,y:p.y};
   if(result.ok)break;
  }
  task.attempts++;task.updated=tick;
  record(log,{tick,task:task.id,type:c.type,building:c.building,unit:c.unit,placement:task.lastPlacement,goal:state.goal,priority:task.priority,...result});
  if(result.ok){
   task.status=["construct-siege","moat"].includes(c.type)?"running":"done";task.reason=undefined;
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
  const cost=options.cost??taskCost(world,command)??{};
  // Prefer the action that ties up less of the current stock at equal urgency.
  const burden=Object.entries(cost).reduce((sum,[id,n])=>sum+n/Math.max(1,world.stock[id]??0),0);
  const benefit=priority/(1+burden);
  proposed.set(key,{command,priority,benefit,lane,key,cost,resources:Object.keys(cost).filter(resource=>cost[resource]>0),
   depends:options.depends??[],workers:options.workers??0,
   startWhen:"affordable-and-valid",finishWhen:command.type==="construct-siege"?"siege-ready":command.type==="moat"?"terrain-changed":"order-accepted",
   selection:options.reason??{kind:lane==="castle"?"fortification":command.type,category:MATCH_BUILDINGS[command.building]?.category,goal:state.goal}});
 };
 collect(offer);
 const prior=new Map(state.tasks.map(t=>[t.key,t]));
 const tasks=state.tasks.filter(t=>t.status==="running"||!lanes.includes(t.lane)||!proposed.has(t.key)&&tick-t.updated<280&&["done","failed"].includes(t.status));
 // Retain blocked proposals through transient changes in demand. Revalidate
 // them with their originating planner before issuing an order.
 for(const task of state.tasks){
  if(lanes.includes(task.lane)&&!proposed.has(task.key)&&["queued","blocked"].includes(task.status)&&tick-task.updated<280){
   tasks.push({...task,deferred:true});
  }
 }
 const newTasks=[...proposed.values()].sort((a,b)=>b.priority-a.priority).slice(0,56);
 for(const current of newTasks){
  const old=prior.get(current.key);
  if(old?.status==="running")continue;
  if(old&&["queued","blocked"].includes(old.status)){
   tasks.push({...old,...current,deferred:false});
  }else if(old?.status==="failed"&&tick-old.updated<settings.economy*old.maxAttempts*2){
   tasks.push(old);
  }else{
   tasks.push({id:++state.sequence,...current,deferred:false,maxAttempts:settings.attempts,status:"queued",attempts:0,ready:tick,updated:tick});
  }
 }
 state.tasks=tasks.sort((a,b)=>Number(["done","failed"].includes(a.status))-Number(["done","failed"].includes(b.status))||Number(!!a.deferred)-Number(!!b.deferred)||b.priority-a.priority||b.updated-a.updated).slice(0,72);
}

function strategicGoal(w,profile){
 const {state,threat,units,side,enemy,tick}=w;
 if(threat.level>=3)return "defend";
 if(state.operations.raid)return state.operations.raid.phase==="retreat"?"regroup":"attack";
 if(w.mode==="ai-castle")return "fortify";
 if(enemy&&units.length>=10&&w.enemies.filter(b=>b.side===enemy.side&&b.fortificationKind).length>=4&&side.stock.gold>=80)return "siege";
 if(enemy&&tick>180&&units.length>=Math.round(20-profile.personality.aggression*12)&&side.population>=8&&side.economy.popularity>=55)return "prepare";
 return "develop";
}

export function advanceSessionAI(ctx,state){
 const {tick,mode}=ctx,{next}=state;
 const due=Object.fromEntries(Object.entries(next).map(([m,t])=>[m,tick>=t]));
 if(!Object.values(due).some(Boolean))return;
 const profile=profiles[state.profile],settings=difficulties[state.difficulty];
 const log=ctx.debug?diagnostics.get(state)??{recent:[],accepted:0,rejected:0,passes:{},timings:{}}:undefined;
 const world=measure(log,"world",()=>analyzeWorld({...ctx,settings},state));
 if(log){
  diagnostics.set(state,log);
  for(const [key,value] of Object.entries(due))if(value)log.passes[key]=(log.passes[key]??0)+1;
 }
 for(const module of Object.keys(due))if(due[module])next[module]=tick+settings[module];
 const submit=(command,priority)=>{
  const result=measure(log,"commands",()=>ctx.execute(command));
  record(log,{tick,type:command.type,goal:state.goal,priority,...result});
  return result.ok;
 };
 if(mode==="battle-ai"){
  state.goal="battle";
  if(due.tactics)measure(log,"tactics",()=>planMilitary({...world,submit},profile));
  return;
 }
 if(!world.keep){
  if(world.lord&&due.tactics){
   world.keep=world.lord;
   world.threat=measure(log,"threat",()=>analyzeThreat(world));
   state.threat=world.threat.level;
   state.goal="defend";
   planMilitary({...world,submit},profile);
  }
  return;
 }
 world.threat=measure(log,"threat",()=>analyzeThreat(world));
 const urgent=world.threat.level>=4&&world.threat.level>state.threat;
 if(due.threat||urgent)state.threat=world.threat.level;
 if(due.strategy||state.threat>=4)state.goal=measure(log,"strategy",()=>strategicGoal(world,profile));
 if(!state.castleFront&&world.enemy)state.castleFront={x:world.enemy.x,y:world.enemy.y};
 if(due.tactics||urgent){
  let commands=0;
  measure(log,"tactics",()=>planMilitary({...world,submit:(command,priority)=>{
   if(commands>=12)return false;
   commands++;
   return submit(command,priority);
  }},profile));
 }
 if(due.economy){
  updateRunningTasks(world);
  const economy=measure(log,"economy-analysis",()=>analyzeEconomy(world,profile));
  if(log)log.economy={foodForecast:economy.forecast,availableWorkers:economy.idle,workerReserve:economy.reserve,production:economy.outputRate,
   consumption:economy.consumption,shortages:economy.shortages,pending:economy.pending,cargo:economy.cargo,inputBuffers:economy.buffer,
   warehouses:economy.stores.map(s=>({id:s.store.id,type:s.store.type,free:s.free,committed:s.committed,moduleCount:s.store.moduleCount})),
   blockers:economy.sites.filter(s=>s.waitingReason).map(s=>({id:s.id,reason:s.waitingReason}))};
  const castleDue=(state.nextCastle??0)<=tick;
  if(castleDue)state.nextCastle=tick+Math.max(settings.economy,settings.threat*10);
  const allowCastle=mode!=="ai-economy"&&(!economy.emergency||world.threat.level>=4);
  if(!allowCastle)state.tasks=state.tasks.filter(t=>t.lane!=="castle"||t.status==="running");
  collectTasks(world,settings,castleDue?["economy","castle"]:["economy"],offer=>{
   measure(log,"economy-plan",()=>planEconomy(world,economy,profile,offer));
   if(castleDue&&allowCastle)measure(log,"castle",()=>planCastle(world,offer,mode));
  });
  measure(log,"task-execution",()=>runTasks(world,settings,log));
 }
}

export function inspectAI(state){
 return state?structuredClone({profile:state.profile,version:state.version,difficulty:state.difficulty,workerReserve:state.workerReserve??profiles[state.profile].workers,goal:state.goal,threat:state.threat,
  operations:state.operations,tasks:state.tasks,schedule:{...state.next,castle:state.nextCastle},diagnostics:diagnostics.get(state)}):undefined;
}
