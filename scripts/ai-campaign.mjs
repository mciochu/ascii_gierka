import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {initRustEngine} from "../src/engine/rust-engine.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {storageCommittedSlots,storageUsedSlots,getResourceTotal} from "../src/engine/logistics.ts";
import {RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
import {measurePathSearches} from "../src/engine/grid.ts";
import {initializeMapOne} from "../src/maps/map-01.ts";
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
const args=process.argv.slice(2).filter(arg=>!arg.startsWith("--")),aiDiagnostics=process.argv.includes("--diagnostics");
const milestones=new Set([300,900,1800,3600,7200]),soak=process.argv.includes("--soak"),memory=[];

const seconds=Number(args[0]??360),size=Number(args[1]??200),participants=Number(args[2]??4);
const aiCount=Number(args[3]??participants),scenarioId=args[4]??"frontier-balanced",difficulty=args[5]??"normal";
assert.ok(Number.isInteger(seconds)&&seconds>0);
assert.ok(Number.isInteger(aiCount)&&aiCount>=0&&aiCount<=participants);
const scenario={id:scenarioId,size,participants};
if(scenario.id==="imported-map-one")await initializeMapOne();
const players=Array.from({length:participants},(_,i)=>({id:"p"+i,nick:"Lord "+i,controller:i<aiCount?"ai":"human",ai:{difficulty}}));
let session=createGameSession(players,0,{scenario,aiDiagnostics});const ids=players.map(p=>p.id),startTime=performance.now();
const initialBuildings=new Map(),developed=new Set();
let peakRss=0,peakJobs=0,reloads=0;
const times=[],countPaths=measurePathSearches();
function inspect(t){
 if(soak&&global.gc)global.gc();
 const cp=session.checkpoint(),view=session.snapshot(0);
 if(t===0||milestones.has(t))memory.push({seconds:t,rssMiB:Math.round(process.memoryUsage().rss/1048576),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)});
 peakRss=Math.max(peakRss,process.memoryUsage().rss);
 for(const side of cp.sides){
  const buildings=cp.entities.filter(e=>e.side===side.side&&e.kind==="building");
  if(t===0)initialBuildings.set(side.side,new Set(buildings.map(b=>b.id)));
  else if(side.ai&&buildings.some(b=>!initialBuildings.get(side.side).has(b.id)))developed.add(side.side);
  const econ=side.economy;assert.ok(Number.isFinite(econ.gold)&&econ.gold>=0,`Invalid gold ${econ.gold} for lord ${side.side} at ${t}s`);
  const known=new Set(econ.villagers.map(v=>v.id)),sites=new Set(econ.worksites.map(w=>w.id)),assigned=new Set();
  for(const w of econ.worksites){assert.ok(cp.entities.some(e=>e.id===w.id&&e.side===side.side));for(const id of w.workerIds){assert.ok(known.has(id));assert.ok(!assigned.has(id));assigned.add(id);}}
  for(const v of econ.villagers)if(v.worksiteId)assert.ok(sites.has(v.worksiteId));
  if(side.ai){
   assert.ok(side.ai.tasks.length<=72);
   const units=Object.values(side.ai.operations).flatMap(op=>op.ids);
   assert.equal(new Set(units).size,units.length,"AI conflicting troop assignments");
  }
  const jobs=econ.villagers.filter(v=>v.logisticsTask).length;
  peakJobs=Math.max(peakJobs,jobs);
  for(const store of econ.logistics.storages){
   assert.ok(storageUsedSlots(store)<=store.capacitySlots);
   assert.ok(storageCommittedSlots(store)<=store.capacitySlots);
   assert.ok(Object.values(store.inventory).every(n=>Number.isFinite(n)&&n>=0));
   for(const workerId of Object.keys(store.reservations??{})) assert.ok(known.has(workerId));
  }
  for(const resource of Object.keys(RESOURCE_DEFINITIONS))assert.ok(Math.abs(getResourceTotal(econ.logistics,resource)-side.stock[resource])<1e-6);
 }
 console.log(JSON.stringify({time:t,phase:view.phase,sides:cp.sides.map(p=>({side:p.side,buildings:view.entities.filter(e=>e.side===p.side&&e.kind==="building").length,units:view.entities.filter(e=>e.side===p.side&&e.kind==="unit").length,pop:p.population,idle:p.population-p.employed,food:p.stock.apples+p.stock.bread+p.stock.meat+p.stock.cheese,gold:p.stock.gold,wood:p.stock.wood,popularity:p.economy.popularity,roster:Object.fromEntries([...new Set(cp.entities.filter(e=>e.side===p.side&&e.kind==="unit").map(e=>e.type))].map(type=>[type,cp.entities.filter(e=>e.side===p.side&&e.kind==="unit"&&e.type===type).length])),
  goal:p.ai?.goal,threat:p.ai?.threat,operations:Object.fromEntries(Object.entries(p.ai?.operations??{}).map(([role,op])=>[role,op.phase])),
  produced:p.economy.worksites.filter(w=>w.productionCycles>0).map(w=>[w.productionType,w.productionCycles]),types:view.entities.filter(e=>e.side===p.side&&e.kind==="building").map(e=>e.type)}))}));
 return cp;
}
inspect(0);
for(let tick=1;tick<=seconds*10&&session.phase==="playing";tick++){
 const startTick=performance.now();
 session.advance(tick*100,ids);
 times.push(performance.now()-startTick);
 if(scenarioId!=="battle-ai"&&tick%100===0&&developed.size<aiCount){
  for(let side=0;side<aiCount;side++){
   if(developed.has(side))continue;
   if(session.snapshot(side).entities.some(e=>e.side===side&&e.kind==="building"&&!initialBuildings.get(side).has(e.id)))developed.add(side);
  }
 }
 if(soak?milestones.has(tick/10):tick%600===0){
  const cp=inspect(tick/10);
  if(aiDiagnostics)console.log(JSON.stringify({tick,ai:cp.sides.filter(s=>s.ai).map(s=>session.inspectAI(s.side))}));
  const restored=restoreGameSession(JSON.parse(JSON.stringify(cp)),tick*100,{aiDiagnostics});
  assert.deepEqual(JSON.parse(JSON.stringify(restored.checkpoint())),JSON.parse(JSON.stringify(cp)));
  session=restored;
  reloads++;
 }
}
const final=inspect(session.snapshot(0).elapsed);
assert.ok(final.tick>0);
if(scenarioId!=="battle-ai"){
 for(const side of final.sides.filter(s=>s.ai))assert.ok(developed.has(side.side),"No construction observed by AI lord "+side.side);
}
times.sort((a,b)=>a-b);
console.log(JSON.stringify({ok:true,requestedSeconds:seconds,elapsed:final.elapsed,completedRequestedDuration:final.tick===seconds*10,
 winner:final.winner,reason:final.reason,scenario,aiCount,difficulty,reloads,peakJobs,memory,pathSearches:countPaths(),p95TickMs:times[Math.floor(times.length*.95)],maxTickMs:times.at(-1),peakRssMiB:Math.round(peakRss/1048576),runtimeSeconds:(performance.now()-startTime)/1000}));
