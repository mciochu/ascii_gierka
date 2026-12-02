import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldToCell,tileAt} from "../src/engine/grid.ts";
import {buildingPlatform} from "../src/engine/building-platforms.ts";
import {resolveFootprintPlacement,releaseBuildingFootprint,releaseKeepCampfire,reserveKeepCampfire} from "../src/engine/placement.ts";
import {canPlaceFortification} from "../src/engine/fortifications.ts";
import {restoreFactionCampfire,createFactionSimulation} from "../src/engine/simulation.ts";
import {arrangeCampfireResidents,advanceCivilianWorld} from "../src/engine/civilian-world.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario={id:"frontier-balanced",size:200,participants:2};
const fresh=()=>createGameSession(players,0,{scenario});
function setup(){const s=fresh(),cp=s.checkpoint(),grid=createScenarioGrid(scenario);for(const [i,t] of cp.changes)grid.tiles[i]={...t};return {s,cp,grid,keep:cp.entities.find(e=>e.side===0&&e.type==="keep")};}
const key=p=>Math.floor(p.x/25)+":"+Math.floor(p.y/25);
test("each keep owns a distinct 2x2 campfire with three walkable protected entrance rows and separate resident positions",()=>{
 const {s,cp,grid}=setup();
 for(const keep of cp.entities.filter(e=>e.type==="keep")){
  const fire=cp.changes.filter(([,t])=>t.campfireOwner===keep.id).map(([,t])=>t);
  const gap=cp.changes.filter(([,t])=>t.keepEntranceId===keep.id).map(([,t])=>t);
  assert.equal(fire.length,4);assert.equal(gap.length,6);
  assert.ok(fire.every(t=>!t.walkable&&!t.buildable&&t.row>=keep.footprintRow+keep.footprintHeight+3));
  assert.equal(Math.min(...fire.map(t=>t.row)),keep.footprintRow+keep.footprintHeight+3);
  assert.ok(gap.every(t=>t.walkable&&!t.buildable));
  assert.equal(worldToCell(grid,buildingPlatform(keep).approach).keepEntranceId,keep.id);
  for(const t of [...fire,...gap]){
   assert.equal(resolveFootprintPlacement(grid,t.col,t.row,{width:1,height:1}),null);
   assert.equal(canPlaceFortification(grid,t.col,t.row,"wall-high"),false);
  }
  const v=cp.sides[keep.side].economy.villagers;
  assert.equal(new Set(v.map(key)).size,v.length);
  assert.ok(v.every(p=>{const t=worldToCell(grid,p);return t?.walkable&&!t.keepEntranceId&&!t.campfireOwner&&Math.hypot(p.x-keep.campfire.x,p.y-keep.campfire.y)<180;}));
  assert.ok(v.some(p=>p.y<keep.campfire.y-25)&&v.some(p=>p.y>keep.campfire.y+25)&&v.some(p=>p.x<keep.campfire.x-25)&&v.some(p=>p.x>keep.campfire.x+25),"residents on all four sides");
  assert.deepEqual(s.snapshot(keep.side).players[keep.side].economy.report.campfire,keep.campfire);
 }
 assert.deepEqual(restoreGameSession(cp,0).checkpoint(),cp);
});
test("returning workers and newly arrived villagers choose free places instead of standing in the fire",()=>{
 const {cp,grid,keep}=setup(),state=createFactionSimulation(keep.campfire,12,40,100,[]);
 arrangeCampfireResidents(state,grid,cp.entities);
 const v=state.villagers[0],start=state.villagers[1];
 Object.assign(v,{x:start.x+25,y:start.y,status:"returning-to-campfire",moveTarget:undefined,movementQueue:[]});
 for(let i=0;i<200&&v.status!=="idle";i++)advanceCivilianWorld(state,grid,.1);
 assert.equal(v.status,"idle");
 assert.equal(new Set(state.villagers.map(key)).size,state.villagers.length);
 const newVillager={...v,id:"villager-99",x:keep.campfire.x,y:keep.campfire.y};
 state.villagers.push(newVillager);arrangeCampfireResidents(state,grid,cp.entities,o=>o.id===newVillager.id);
 assert.equal(new Set(state.villagers.map(key)).size,state.villagers.length);
 assert.ok(worldToCell(grid,newVillager).walkable&&!worldToCell(grid,newVillager).keepEntranceId);
});
test("destroying the keep releases all its attached fire and entrance tiles",()=>{
 const {cp,keep}=setup();keep.health=0;
 const r=restoreGameSession(cp,0);r.advance(100,["a","b"]);
 const after=r.checkpoint();
 assert.ok(!after.changes.some(([,t])=>t.campfireOwner===keep.id||t.keepEntranceId===keep.id));
});
test("old campfire location migrates only if the new courtyard is free",()=>{
 const {cp,keep}=setup(),old={x:keep.x+100,y:keep.y+75};
 delete keep.campfire;cp.sides[0].campfire=old;
 cp.changes=cp.changes.filter(([,t])=>t.campfireOwner!==keep.id&&t.keepEntranceId!==keep.id);
 const r=restoreGameSession(cp,0),after=r.checkpoint(),newKeep=after.entities.find(e=>e.id===keep.id);
 assert.deepEqual(newKeep.campfire,{x:keep.x,y:keep.y+200});
 assert.deepEqual(after.sides[0].campfire,newKeep.campfire);
 assert.equal(after.sides[0].economy.villagers.length,cp.sides[0].economy.villagers.length);
});

test("one-row courtyard migrates to three rows; blocked relocation retains old courtyard",()=>{
 for(const blocked of [false,true]){
  const {cp,grid,keep}=setup();
  releaseKeepCampfire(grid,keep);
  assert.ok(reserveKeepCampfire(grid,keep,1));
  cp.sides[0].campfire={...keep.campfire};
  const old={...keep.campfire};
  if(blocked){
   // A saved soldier occupies the prospective fire; never erase it.
   const unit=cp.entities.find(e=>e.side===0&&e.type==="spearmen");
   unit.x=keep.x-12.5;unit.y=keep.y+187.5;
  }
  const base=createScenarioGrid(scenario),keys=["walkable","buildable","structureId","fortificationId","structureHeight","campfireOwner","keepEntranceId"];
  cp.changes=grid.tiles.flatMap((t,i)=>keys.some(k=>t[k]!==base.tiles[i][k])?[[i,{...t}]]:[]);
  const r=restoreGameSession(cp,0),after=r.checkpoint(),b=after.entities.find(e=>e.id===keep.id);
  assert.deepEqual(b.campfire,blocked?old:{x:keep.x,y:keep.y+200});
  assert.equal(after.changes.filter(([,t])=>t.campfireOwner===b.id).length,4);
  assert.equal(after.changes.filter(([,t])=>t.keepEntranceId===b.id).length,blocked?2:6);
  assert.equal(after.entities.length,cp.entities.length);
 }
});
