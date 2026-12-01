import test from "node:test";
import assert from "node:assert/strict";
import {createWorldGrid} from "../src/engine/grid.ts";
import {createFactionSimulation} from "../src/engine/simulation.ts";
import {advanceCivilianWorld} from "../src/engine/civilian-world.ts";
test("a courier retains cargo when destination is destroyed and redirects to real storage",()=>{
 const grid=createWorldGrid(),origin={x:3000,y:3000};
 const storage={id:"replacement",type:"stockpile",x:3100,y:3000,capacitySlots:100,moduleCount:0,inventory:{}};
 const state=createFactionSimulation(origin,1,12,100,[storage]),v=state.villagers[0];
 Object.assign(v,{status:"hauling-output",cargo:[{resource:"wood",amount:4}],logisticsTask:"deliver-output",targetStorageId:"destroyed",returnWorksiteId:"destroyed-worksite",worksiteId:"destroyed-worksite",moveTarget:{x:3500,y:3500}});
 advanceCivilianWorld(state,grid,0);
 assert.equal(v.targetStorageId,"replacement");assert.equal(v.worksiteId,undefined);assert.equal(v.cargo[0].amount,4);
 for(let i=0;i<100;i++)advanceCivilianWorld(state,grid,0.1);
 assert.equal(state.logistics.storages[0].inventory.wood,4);assert.equal(v.cargo,undefined);
});
test("cargo waits when no compatible storage exists; no imaginary inventory",()=>{
 const grid=createWorldGrid(),state=createFactionSimulation({x:3000,y:3000},1,12,100,[]),v=state.villagers[0];
 Object.assign(v,{status:"hauling-output",cargo:[{resource:"wood",amount:4}],logisticsTask:"deliver-output",targetStorageId:"destroyed"});
 advanceCivilianWorld(state,grid,0);
 assert.equal(v.status,"waiting-for-route");assert.equal(v.cargo[0].amount,4);assert.equal(state.logistics.storages.length,0);
});
