import test from "node:test";
import assert from "node:assert/strict";
import "./rust-engine.setup.mjs";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {createResourceNodes} from "../src/engine/resource-nodes.ts";
import {createFireSystemState,igniteFire} from "../src/engine/fire-system.ts";
import {advanceCivilianWorld} from "../src/engine/civilian-world.ts";
import {addWorksite,advanceProduction,advanceSimulation,createFactionSimulation,loseVillager,
 pickupProductionInput,setWorksiteEnabled,settleMonth,spendStoredResource,storeResource} from "../src/engine/simulation.ts";
import {availableResource,getResourceTotal,removeStorage,reserveStorage,storageCommittedSlots,tradeAtMarket,withdrawResource} from "../src/engine/logistics.ts";

const scenario={id:"frontier-balanced",size:200,participants:2};
const fixture=(distances=[42])=>{
 const grid=createScenarioGrid(scenario),p=(col,row)=>worldPositionForCell(grid,col,row);
 const storages=distances.map((col,i)=>({id:"store-"+i,type:"stockpile",...p(col,24),capacitySlots:1,moduleCount:0,inventory:{}}));
 const state=createFactionSimulation(p(42,27),8,20,600,storages);
 function site(id,type,workers,col){
  addWorksite(state,{id,kind:"production",productionType:type,requiredWorkers:workers,workerIds:[],...p(col,27)});
  const site=state.worksites.find(w=>w.id===id);
  for(const v of state.villagers.filter(v=>v.worksiteId===id))Object.assign(v,{status:"working",x:site.x,y:site.y});
  return site;
 }
 return {state,grid,p,site,store:i=>state.logistics.storages[i]};
};

test("two mills cannot reserve the same wheat; trade and Rust honour the reservation until physical pickup",()=>{
 const {state,site,store}=fixture();
 const mill=site("m1","mill",3,42),second=site("m2","mill",3,44);
 assert.equal(storeResource(state,"store-0","wheat",1),1);
 advanceProduction(state,.1);
 const carrier=state.villagers.find(v=>v.id===mill.workerIds[0]);
 assert.equal(carrier.status,"fetching-input");
 assert.equal(state.villagers.find(v=>v.id===second.workerIds[0]).status,"working");
 assert.equal(getResourceTotal(state.logistics,"wheat"),1);
 assert.equal(availableResource(store(0),"wheat"),0);
 assert.equal(withdrawResource(store(0),"wheat",1),0);
 assert.equal(spendStoredResource(state,"wheat",1),false);
 assert.equal(tradeAtMarket(state.logistics,600,"wheat",1,"sell").ok,false);
 assert.equal(pickupProductionInput(state,carrier.id),true);
 assert.equal(availableResource(store(0),"wheat"),0);
 assert.deepEqual(carrier.cargo,[{resource:"wheat",amount:1}]);
 assert.equal(store(0).reservations,undefined);
 assert.equal(pickupProductionInput(state,carrier.id),false);
});

test("delivery space survives Rust operations; destroying the store redirects the whole batch",()=>{
 const {state,grid,site,store}=fixture([42,48]);
 const cutter=site("wood-a","woodcutter",1,42);
 store(0).inventory={wood:6};store(1).inventory={wood:6};
 advanceProduction(state,22);
 const carrier=state.villagers.find(v=>v.id===cutter.workerIds[0]);
 assert.equal(carrier.targetStorageId,"store-0");
 assert.equal(storageCommittedSlots(store(0)),1);
 assert.equal(storeResource(state,"store-0","wood",1),0);
 assert.equal(storeResource(state,"store-0","iron",1),0);
 assert.equal(tradeAtMarket(state.logistics,600,"iron",1,"buy").ok,false);
 assert.deepEqual(carrier.cargo,[{resource:"wood",amount:4}]);
 assert.equal(removeStorage(state.logistics,"store-0").inventory.wood,6);
 const start={x:carrier.x,y:carrier.y};
 advanceCivilianWorld(state,grid,.1);
 assert.equal(carrier.targetStorageId,"store-1");
 assert.ok(Math.hypot(carrier.x-start.x,carrier.y-start.y)<=7.60001,"worker moves at walking speed");
 assert.equal(getResourceTotal(state.logistics,"wood"),6);
 for(let i=0;i<80&&carrier.cargo?.length;i++){
  advanceSimulation(state,.1);
  advanceCivilianWorld(state,grid,.1);
 }
 assert.equal(carrier.cargo,undefined);
 assert.equal(getResourceTotal(state.logistics,"wood"),10);
 assert.equal(state.logistics.storages[0].reservations,undefined);
});

test("pausing a site and losing a worker release reservations without creating stock",()=>{
 const {state,site,store}=fixture();
 const a=site("m1","mill",3,42);
 store(0).inventory={wheat:1};
 advanceProduction(state,.1);
 const first=a.workerIds[0];
 assert.ok(store(0).reservations[first]);
 assert.equal(setWorksiteEnabled(state,a.id,false),true);
 advanceProduction(state,.1);
 assert.equal(store(0).reservations,undefined);
 assert.equal(withdrawResource(store(0),"wheat",1),1);
 const second=site("wood","woodcutter",1,45);
 advanceProduction(state,22);
 const courier=second.workerIds[0];
 assert.ok(store(0).reservations[courier]);
 loseVillager(state,courier);
 assert.equal(store(0).reservations,undefined);
 assert.equal(availableResource(store(0),"wood"),0);
 assert.ok(!second.workerIds.includes(courier));
});

test("shared natural nodes deplete, survive checkpoint restore and regenerate on the simulation clock",()=>{
 const {grid,p}=fixture(),forest=p(27,44),deer=p(42,25);
 Object.assign(worldToCell(grid,forest),{walkable:true,terrain:"forest"});
 const nodes=createResourceNodes(grid);
 assert.equal(nodes.harvest("forest",forest,30),true);
 assert.equal(nodes.harvest("forest",forest,30),false);
 assert.equal(nodes.harvest("deer",deer,45),true);
 assert.equal(nodes.harvest("deer",deer,50),true);
 assert.equal(nodes.harvest("deer",deer,51),false);
 const restored=createResourceNodes(grid);
 restored.restore(JSON.parse(JSON.stringify(nodes.checkpoint(55))));
 assert.equal(restored.available("forest",forest,209),false);
 assert.equal(restored.available("forest",forest,210),true);
 assert.equal(restored.available("deer",deer,164),false);
 assert.equal(restored.available("deer",deer,165),true);
});

test("output reservations cannot overbook stacks or be double-booked by one worker",()=>{
 const {store}=fixture();
 assert.ok(reserveStorage(store(0),"a","output",[{resource:"wood",amount:8}]));
 assert.equal(reserveStorage(store(0),"a","output",[{resource:"wood",amount:2}]),false);
 assert.equal(reserveStorage(store(0),"b","output",[{resource:"wood",amount:3}]),false);
 assert.ok(reserveStorage(store(0),"b","output",[{resource:"wood",amount:2}]));
 assert.equal(reserveStorage(store(0),"c","output",[{resource:"stone",amount:1}]),false);
 assert.equal(storageCommittedSlots(store(0)),1);
});

test("short rations cause limited illness and an apothecary must travel to treat a civilian",()=>{
 const {state,grid,p}=fixture();
 addWorksite(state,{id:"doctor",kind:"service",serviceType:"apothecary",requiredWorkers:1,workerIds:[],...p(44,27)});
 const doctor=state.villagers.find(v=>v.worksiteId==="doctor");
 const patient=state.villagers.find(v=>v!==doctor);
 Object.assign(doctor,p(44,27),{status:"working"});
 Object.assign(patient,p(48,27),{health:25});
 state.villagers.push(state.villagers.shift());
 assert.ok(settleMonth(state).messages.some(message=>message.includes("zachorował")));
 assert.ok(patient.illUntil>0);assert.equal(state.villagers.filter(v=>v.illUntil>0).length,1);
 const services={team:"player",entities:[],fireSystem:createFireSystemState()};
 advanceCivilianWorld(state,grid,.1,services);
 assert.equal(doctor.status,"servicing");assert.equal(patient.health,25);
 for(let i=0;i<30&&patient.illUntil;i++){advanceSimulation(state,.1);advanceCivilianWorld(state,grid,.1,services);}
 assert.equal(patient.illUntil,undefined);assert.equal(patient.health,33);
 assert.equal(doctor.status,"returning-to-work");
});

test("a worker killed by fire releases the worksite and the delivery space",()=>{
 const {state,grid,site,store}=fixture();
 const cutter=site("cutter","woodcutter",1,42);
 advanceProduction(state,22);
 const worker=state.villagers.find(v=>v.worksiteId===cutter.id),tile=worldToCell(grid,worker);
 assert.ok(store(0).reservations[worker.id]);
 worker.health=1;
 const fireSystem=createFireSystemState();igniteFire(fireSystem,tile.col,tile.row,90);
 advanceCivilianWorld(state,grid,.1,{team:"player",entities:[],fireSystem});
 assert.ok(!state.villagers.includes(worker));
 assert.ok(!cutter.workerIds.includes(worker.id));
 assert.equal(store(0).reservations,undefined);
 assert.equal(getResourceTotal(state.logistics,"wood"),0);
});
