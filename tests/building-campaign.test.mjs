import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {initRustEngine,rustCall} from "../src/engine/rust-engine.ts";
import {createFactionSimulation,addWorksite,advanceSimulation,syncPopulationCounters,syncResourceCounters,setWorksiteEnabled,totalResource} from "../src/engine/simulation.ts";
import {advanceCivilianWorld} from "../src/engine/civilian-world.ts";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {createResourceNodes} from "../src/engine/resource-nodes.ts";
import {findProductionSource} from "../src/engine/construction.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {PRODUCTION_RECIPES,RESOURCE_DEFINITIONS,productionBatch} from "../src/engine/economy-rules.ts";
import {storageUsedSlots} from "../src/engine/logistics.ts";
const scenario={id:"frontier-balanced",size:200,participants:2};
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
test("derived population and inventory counters agree with Rust for a mixed staffed economy",()=>{
 const state=createFactionSimulation({x:1000,y:750},8,20,600,[{id:"s",type:"stockpile",x:1000,y:750,capacitySlots:100,moduleCount:0,inventory:{wood:4,stone:3,beer:2}},{id:"g",type:"granary",x:1025,y:750,capacitySlots:100,moduleCount:0,inventory:{bread:3,apples:6}}]);
 addWorksite(state,{id:"inn",kind:"inn",requiredWorkers:1,workerIds:[],x:1000,y:750,inputBuffer:{beer:1}});
 addWorksite(state,{id:"church",kind:"religion",buildingType:"church",requiredWorkers:1,workerIds:[],x:1000,y:750});
 state.villagers.find(v=>v.worksiteId==="inn").status="working";
 syncPopulationCounters(state);syncResourceCounters(state);
 const rust=rustCall("sync_resource_counters",rustCall("sync_population_counters",state));
 for(const key of ["population","unemployed","churches","cathedrals","taverns","food","foodTypes","wood","stone","beerBarrels"])assert.equal(state[key],rust[key],key);
 for(const id of Object.keys(RESOURCE_DEFINITIONS))assert.equal(totalResource(state,id),rustCall("total_resource",state,{resource:id}),id);
});
test("lightweight ticks agree with the WASM economy through a birth, departure and month end",()=>{
 const state=createFactionSimulation({x:1228,y:1015},8,20,600,[{id:"g",type:"granary",x:1228,y:1020,capacitySlots:100,moduleCount:0,inventory:{apples:50}}]);
 state.spawnProgress=.98;
 state.villagers[2].status="leaving";state.villagers[2].departureStartedAt=-58;
 state.villagers[0].blessedUntil=.75;
 let reference=structuredClone(state);
 const normalize=value=>JSON.parse(JSON.stringify(value,(_,item)=>typeof item==="number"?Number(item.toFixed(8)):item));
 for(let i=0;i<320;i++){
  const report=advanceSimulation(state,.1);
  const result=rustCall("advance_simulation",reference,{deltaSeconds:.1});
  reference=result.state;
  assert.deepEqual(normalize(report),normalize(result.value));
  assert.deepEqual(normalize(state),normalize(reference),"tick "+i);
 }
});
test("six minute economy from zero intermediates: grain, flour, bread, beer, livestock, armor and weapons",()=>{
 const grid=createScenarioGrid(scenario),p=(x,y)=>worldPositionForCell(grid,x,y);
 const stores=["stockpile","granary","armory"].map((type,i)=>({id:type,type,...p(39+i*3,24),capacitySlots:250,moduleCount:0,inventory:type==="granary"?{apples:160}:{}}));
 const state=createFactionSimulation(p(42,30),20,20,600,stores);
 for(let c=31;c<=37;c++)Object.assign(worldToCell(grid,p(c,30)),{terrain:"forest",walkable:true,buildable:false});
 const nodes=createResourceNodes(grid),services={team:"player",entities:[],fireSystem:createFireSystemState(),gathering:{
  available:(kind,point)=>nodes.available(kind,point,state.elapsedSeconds),
  find:(site,kind)=>findProductionSource(grid,[],site.productionType,site,point=>nodes.available(kind,point,state.elapsedSeconds)),
  harvest:(kind,point)=>nodes.harvest(kind,point,state.elapsedSeconds),
 }};
 const specs=[["wheat-farm",36,27],["mill",39,27],["bakery",42,27],["hop-farm",45,27],["brewery",48,27],["inn",48,24],["dairy-farm",36,30],["tanner",39,30],["iron-mine",45,30],["blacksmith",48,30],["armourer",42,33],["bowyer",39,33],["poleturner",45,33],["woodcutter",38,30]];
 for(const [type,x,y] of specs)addWorksite(state,{id:type,kind:type==="inn"?"inn":"production",productionType:type==="inn"?undefined:type,requiredWorkers:type==="inn"?1:PRODUCTION_RECIPES[type].workers,workerIds:[],...p(x,y),inputBuffer:{},sourceRequired:type==="woodcutter"});
 const intermediates=["wood","wheat","flour","hops","beer","cows","iron","bread","leatherArmor","plateArmor","mace","bow","spear"];
 for(const id of intermediates)assert.equal(totalResource(state,id),0);
 const peak={},reports=[];let tick=0;
 function advance(n){for(let i=0;i<n;i++){tick++;reports.push(...advanceSimulation(state,.1));advanceCivilianWorld(state,grid,.1,services);syncPopulationCounters(state);syncResourceCounters(state);
 if(tick%10===0){for(const id of intermediates)peak[id]=Math.max(peak[id]??0,totalResource(state,id));}
 if(tick%100===0){for(const store of state.logistics.storages){assert.ok(storageUsedSlots(store)<=store.capacitySlots);assert.ok(Object.values(store.inventory).every(n=>Number.isFinite(n)&&n>=0));}const ids=new Set(state.villagers.map(v=>v.id));for(const site of state.worksites)for(const id of site.workerIds)assert.ok(ids.has(id));}
 }}
 advance(1800);
 assert.ok(peak.bread>0&&peak.beer>0&&peak.leatherArmor>0,"complete chains before pause: "+JSON.stringify(peak));
 const before=state.worksites.find(w=>w.id==="bakery").productionCycles;
 setWorksiteEnabled(state,"bakery",false);advance(300);assert.equal(state.worksites.find(w=>w.id==="bakery").productionCycles,before);
 setWorksiteEnabled(state,"bakery",true);advance(1500);
 assert.ok(state.worksites.find(w=>w.id==="bakery").productionCycles>before);
 for(const id of intermediates)assert.ok(peak[id]>0,id+" was never physically delivered");
 assert.ok(reports.length>=11);assert.ok(reports.some(r=>r.modifiers.beer>0));assert.ok(state.population>0);assert.ok(state.gold>=0);
 // Account for warehouse, buffer, pending batch and carried goods; the inputs
 // of a running cycle are already consumed. Food and inn service are sinks.
 const ledger={apples:160};
 for(const site of state.worksites){
  if(!site.productionType)continue;
  const r=PRODUCTION_RECIPES[site.productionType],cycles=site.productionCycles??0;
  for(let i=1;i<=cycles;i++)for(const item of productionBatch(site.productionType,i,site.outputVariant))ledger[item.resource]=(ledger[item.resource]??0)+item.amount;
  if(r.input)ledger[r.input.resource]=(ledger[r.input.resource]??0)-(cycles+((site.productionProgress??0)>0?1:0))*r.input.amount;
 }
 const accounted=id=>totalResource(state,id)+state.villagers.reduce((n,v)=>n+(v.cargo??[]).filter(c=>c.resource===id).reduce((a,c)=>a+c.amount,0),0)+state.worksites.reduce((n,w)=>n+(w.inputBuffer?.[id]??0)+(w.pendingOutputs??(w.pendingOutput?[w.pendingOutput]:[])).filter(c=>c.resource===id).reduce((a,c)=>a+c.amount,0),0);
 for(const id of ["wood","wheat","flour","hops","cows","iron","leatherArmor","plateArmor","mace","bow","spear"])assert.ok(Math.abs((ledger[id]??0)-accounted(id))<1e-6,id+" ledger: "+ledger[id]+" vs "+accounted(id));
 const beerConsumed=reports.reduce((beer,report)=>beer+report.beerConsumed,0);
 assert.ok(Math.abs((ledger.beer??0)-beerConsumed-accounted("beer"))<1e-6);
 const food=["apples","bread","cheese","meat"],producedFood=food.reduce((n,id)=>n+(ledger[id]??0),0),remainingFood=food.reduce((n,id)=>n+accounted(id),0);
 assert.ok(Math.abs(producedFood-reports.reduce((n,r)=>n+r.foodConsumed,0)-remainingFood)<1e-5);

});

