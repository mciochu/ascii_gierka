import test from "node:test";
import assert from "node:assert/strict";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {createFactionSimulation,addWorksite,totalResource,settleMonth,getPopularityModifiers,setWorksiteEnabled} from "../src/engine/simulation.ts";
import {advanceCivilianWorld} from "../src/engine/civilian-world.ts";
import {PRODUCTION_RECIPES,PRODUCTION_VARIANTS,RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
import {createFireSystemState,igniteFire} from "../src/engine/fire-system.ts";
const scenario={id:"frontier-balanced",size:200,participants:2};
function setup(){
 const grid=createScenarioGrid(scenario),p=(c,r)=>worldPositionForCell(grid,c,r);
 const stores=["stockpile","granary","armory"].map((type,i)=>({id:type,type,...p(39+i*3,24),capacitySlots:100,moduleCount:0,inventory:{}}));
 const state=createFactionSimulation(p(42,30),8,20,600,stores);
 const tick=(services)=>{state.elapsedSeconds+=.1;advanceCivilianWorld(state,grid,.1,services);};
 function runUntil(predicate,max=1800,services){for(let i=0;i<max;i++){tick(services);if(predicate())return i+1;}assert.fail("Timed out: "+JSON.stringify(state.worksites)+" "+JSON.stringify(state.villagers));}
 return {grid,state,p,tick,runUntil};
}
for(const [type,recipe] of Object.entries(PRODUCTION_RECIPES)){
 for(const variant of PRODUCTION_VARIANTS[type]??[recipe.output.resource]){
  test("physical production: "+type+" → "+variant,()=>{
   const {state,p,tick,runUntil}=setup(),siteId="work";
   if(recipe.input){const s=state.logistics.storages.find(s=>s.type===RESOURCE_DEFINITIONS[recipe.input.resource].storage);s.inventory[recipe.input.resource]=recipe.input.amount*6;}
   addWorksite(state,{id:siteId,kind:"production",productionType:type,requiredWorkers:recipe.workers,workerIds:[],enabled:true,...p(42,27),productionProgress:0,outputVariant:variant,...(["forest","deer"].includes(recipe.source)?{sourceRequired:true,sourceX:p(36,27).x,sourceY:p(36,27).y}:{})});
   if(recipe.requiresOx)addWorksite(state,{id:"ox",kind:"production",requiredWorkers:1,workerIds:[],...p(46,27),oxTetherFor:siteId});
   let carried=false,visitedSource=false,collection=false;
   const source=p(36,27);
   runUntil(()=>{
    carried ||= state.villagers.some(v=>v.cargo?.some(c=>c.resource===variant));
    visitedSource ||= state.villagers.some(v=>v.gatherReady&&Math.hypot(v.x-source.x,v.y-source.y)<2);
    collection ||= state.villagers.some(v=>v.status==="collecting-output"&&!v.cargo);
    return totalResource(state,variant)>=recipe.output.amount;
   });
   assert.ok(carried,"output must travel with worker before entering stock");
   if(["forest","deer"].includes(recipe.source))assert.ok(visitedSource);
   if(recipe.requiresOx)assert.ok(collection);
   assert.equal(totalResource(state,variant),recipe.output.amount);
   if(recipe.input)assert.equal(totalResource(state,recipe.input.resource),recipe.input.amount*5);
   runUntil(()=>totalResource(state,variant)>=recipe.output.amount*2);
   if(recipe.requiresOx){const ox=state.worksites.find(w=>w.id==="ox");assert.equal(ox.workerIds.length,1);assert.equal(state.villagers.find(v=>v.id===ox.workerIds[0]).worksiteId,"ox");}
  });
 }
}
test("inn requires a physical delivery and consumes buffered beer, not warehouse inventory",()=>{
 const {state,p,runUntil}=setup();state.logistics.storages[0].inventory.beer=2;
 addWorksite(state,{id:"inn",kind:"inn",requiredWorkers:1,workerIds:[],...p(42,27)});
 assert.equal(getPopularityModifiers(state).beer,0);
 runUntil(()=>state.villagers.some(v=>v.status==="returning-to-work"&&v.cargo?.some(c=>c.resource==="beer")));
 assert.equal(getPopularityModifiers(state).beer,0);assert.equal(totalResource(state,"beer"),1);
 runUntil(()=>getPopularityModifiers(state).beer>0);
 const report=settleMonth(state);assert.equal(report.modifiers.beer,8);assert.equal(totalResource(state,"beer"),1);
 assert.ok(Math.abs(report.beerConsumed-state.population*.144/30)<1e-8);
 assert.ok(Math.abs(state.worksites[0].inputBuffer.beer-(1-report.beerConsumed))<1e-8);
});
test("water carrier must travel to a fire and return; a paused well has no magical effect",()=>{
 const {state,p,grid,runUntil,tick}=setup(),fireSystem=createFireSystemState(),target=p(46,27),tile=worldToCell(grid,target);
 igniteFire(fireSystem,tile.col,tile.row,40);
 addWorksite(state,{id:"well",kind:"service",serviceType:"well",requiredWorkers:1,workerIds:[],...p(42,27)});
 const services={team:"player",entities:[],fireSystem},key=tile.col+","+tile.row;
 runUntil(()=>state.villagers.some(v=>v.status==="servicing"),200,services);
 assert.equal(fireSystem.cells.get(key).intensity,40);
 runUntil(()=>fireSystem.cells.get(key).intensity===15,200,services);
 assert.ok(state.villagers.some(v=>v.status==="returning-to-work"));
 setWorksiteEnabled(state,"well",false);
 for(let i=0;i<200;i++)tick(services);
 assert.equal(fireSystem.cells.get(key).intensity,15);
});
test("medic travels to injured friendly soldier only",()=>{
 const {state,p,runUntil}=setup(),fireSystem=createFireSystemState();
 const friendly={id:"friendly",team:"player",kind:"unit",health:10,maxHealth:30,...p(46,27)},enemy={...friendly,id:"enemy",team:"enemy"};
 addWorksite(state,{id:"medic",kind:"service",serviceType:"apothecary",requiredWorkers:1,workerIds:[],...p(42,27)});
 const services={team:"player",entities:[enemy,friendly],fireSystem};
 runUntil(()=>state.villagers.some(v=>v.status==="servicing"),200,services);assert.equal(friendly.health,10);
 runUntil(()=>friendly.health===18,200,services);assert.equal(enemy.health,10);assert.ok(state.villagers.some(v=>v.status==="returning-to-work"));
});
test("pausing a workshop in transit preserves and delivers its cargo",()=>{
 const {state,p,runUntil}=setup();
 addWorksite(state,{id:"orchard",kind:"production",productionType:"apple-orchard",requiredWorkers:1,workerIds:[],...p(42,27)});
 runUntil(()=>state.villagers.some(v=>v.status==="hauling-output"&&v.cargo?.length));
 assert.equal(totalResource(state,"apples"),0);
 setWorksiteEnabled(state,"orchard",false);
 runUntil(()=>totalResource(state,"apples")===4);
 assert.equal(state.worksites[0].enabled,false);assert.equal(state.villagers.some(v=>v.cargo?.length),false);
});
test("a worker blocked by a sealed perimeter retains its job and resumes when the entrance opens",()=>{
 const {state,grid,p,runUntil,tick}=setup(),site=p(46,27),cell=worldToCell(grid,site);
 const blocked=[];
 for(let y=cell.row-1;y<=cell.row+1;y++)for(let x=cell.col-1;x<=cell.col+1;x++){
  if(x===cell.col&&y===cell.row)continue;
  const tile=grid.tiles[y*grid.columns+x];blocked.push({tile,walkable:tile.walkable});tile.walkable=false;
 }
 addWorksite(state,{id:"sealed",kind:"production",productionType:"apple-orchard",requiredWorkers:1,workerIds:[],...site});
 runUntil(()=>state.villagers.some(v=>v.status==="waiting-for-route"),200);
 const worker=state.villagers.find(v=>v.status==="waiting-for-route"),id=worker.id,retry=worker.routeRetryAt;
 assert.equal(worker.worksiteId,"sealed");assert.ok(retry>state.elapsedSeconds);
 for(let i=0;i<5;i++)tick();
 assert.equal(state.villagers.find(v=>v.id===id).routeRetryAt,retry);
 for(const {tile,walkable} of blocked)tile.walkable=walkable;
 runUntil(()=>totalResource(state,"apples")>0,1000);
 assert.equal(state.worksites[0].workerIds[0],id);
});
