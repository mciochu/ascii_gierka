import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {initRustEngine} from "../src/engine/rust-engine.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {storageCommittedSlots,storageUsedSlots,getResourceTotal} from "../src/engine/logistics.ts";
import {RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
import {initializeMapOne} from "../src/maps/map-01.ts";
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
const seconds=Number(process.argv[2]??360),size=Number(process.argv[3]??200),participants=Number(process.argv[4]??4);
const aiCount=Number(process.argv[5]??participants),scenarioId=process.argv[6]??"frontier-balanced";
assert.ok(Number.isInteger(seconds)&&seconds>0);
assert.ok(Number.isInteger(aiCount)&&aiCount>=0&&aiCount<=participants);
const scenario={id:scenarioId,size,participants};
if(scenario.id==="imported-map-one")await initializeMapOne();
const players=Array.from({length:participants},(_,i)=>({id:"p"+i,nick:"Lord "+i,controller:i<aiCount?"ai":"human"}));
let session=createGameSession(players,0,{scenario});const ids=players.map(p=>p.id),start=session.snapshot(0),startTime=performance.now();
let peakRss=0,peakJobs=0,reloads=0;
function inspect(t){
 const cp=session.checkpoint(),view=session.snapshot(0);
 peakRss=Math.max(peakRss,process.memoryUsage().rss);
 for(const side of cp.sides){
  const econ=side.economy;assert.ok(Number.isFinite(econ.gold)&&econ.gold>=0);
  const known=new Set(econ.villagers.map(v=>v.id)),sites=new Set(econ.worksites.map(w=>w.id)),assigned=new Set();
  for(const w of econ.worksites){assert.ok(cp.entities.some(e=>e.id===w.id&&e.side===side.side));for(const id of w.workerIds){assert.ok(known.has(id));assert.ok(!assigned.has(id));assigned.add(id);}}
  for(const v of econ.villagers)if(v.worksiteId)assert.ok(sites.has(v.worksiteId));
  const stores=new Map(econ.logistics.storages.map(store=>[store.id,store]));
  const jobs=econ.villagers.filter(v=>v.logisticsTask).length;
  peakJobs=Math.max(peakJobs,jobs);
  for(const store of stores.values()){
   assert.ok(storageUsedSlots(store)<=store.capacitySlots);
   assert.ok(storageCommittedSlots(store)<=store.capacitySlots);
   assert.ok(Object.values(store.inventory).every(n=>Number.isFinite(n)&&n>=0));
   for(const workerId of Object.keys(store.reservations??{})) assert.ok(known.has(workerId));
  }
  for(const resource of Object.keys(RESOURCE_DEFINITIONS))assert.ok(Math.abs(getResourceTotal(econ.logistics,resource)-side.stock[resource])<1e-6);
 }
 console.log(JSON.stringify({time:t,phase:view.phase,sides:cp.sides.map(p=>({side:p.side,buildings:view.entities.filter(e=>e.side===p.side&&e.kind==="building").length,units:view.entities.filter(e=>e.side===p.side&&e.kind==="unit").length,pop:p.population,idle:p.population-p.employed,food:p.stock.apples+p.stock.bread+p.stock.meat+p.stock.cheese,gold:p.stock.gold,wood:p.stock.wood,popularity:p.economy.popularity,types:view.entities.filter(e=>e.side===p.side&&e.kind==="building").map(e=>e.type)}))}));
 return cp;
}
inspect(0);
for(let tick=1;tick<=seconds*10&&session.phase==="playing";tick++){
 session.advance(tick*100,ids);
 if(tick%600===0){
  const cp=inspect(tick/10);
  const restored=restoreGameSession(JSON.parse(JSON.stringify(cp)),tick*100);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.checkpoint())),JSON.parse(JSON.stringify(cp)));
  session=restored;
  reloads++;
 }
}
const final=inspect(session.snapshot(0).elapsed);
assert.ok(final.tick>0);
if(aiCount)assert.ok(final.entities.filter(e=>e.kind==="building").length>start.entities.filter(e=>e.kind==="building").length||final.phase==="finished","AI never developed its settlement");
console.log(JSON.stringify({ok:true,requestedSeconds:seconds,elapsed:final.elapsed,completedRequestedDuration:final.tick===seconds*10,
 scenario,aiCount,reloads,peakJobs,peakRssMiB:Math.round(peakRss/1048576),runtimeSeconds:(performance.now()-startTime)/1000}));
