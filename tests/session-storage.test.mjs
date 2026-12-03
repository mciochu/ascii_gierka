import {expandAtEdge} from "./helpers/storage-expansion.mjs";
import {storageExpansionPoints} from "../src/engine/construction.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
for(const type of ["stockpile","granary","armory"])test("physical "+type+" module, own inventory, checkpoint and full undo refund",()=>{
 const s=createGameSession(players,0),a=s.snapshot(0),storage=a.entities.find(e=>e.side===0&&e.type===type);
 assert.throws(()=>s.command(1,{type:"expand-storage",building:storage.id}),{status:403});
 assert.throws(()=>s.command(0,{type:"expand-storage",building:storage.id}),/Wskaż miejsce/);
 const point=expandAtEdge(s,storage);const b=s.snapshot(0),module=b.entities.find(e=>e.storageParentId===storage.id);
 assert.ok(module);assert.equal(module.type,type+"-module");
 assert.equal(module.width,storage.width);assert.equal(module.height,storage.height);assert.equal(module.storageModuleSlots,100);
 assert.equal(module.x,(Math.floor(point.x/25)-Math.floor((module.width-1)/2)+module.width/2)*25);
 assert.equal(module.y,(Math.floor(point.y/25)-Math.floor((module.height-1)/2)+module.height/2)*25);
 assert.equal(b.players[0].stock.wood,a.players[0].stock.wood-40);assert.equal(b.players[0].stock.stone,a.players[0].stock.stone-15);
 assert.equal(b.players[0].economy.storages.find(e=>e.id===storage.id).capacitySlots,200);
 const r=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);assert.deepEqual(r.snapshot(0),b);
 r.command(0,{type:"undo-build"});const after=r.snapshot(0);assert.equal(after.entities.some(e=>e.id===module.id),false);assert.deepEqual(after.players[0].stock,a.players[0].stock);assert.equal(after.players[0].economy.storages.find(e=>e.id===storage.id).capacitySlots,100);
});

test("destroying a warehouse extension shrinks capacity without teleporting overflow",()=>{
 const session=createGameSession(players,0);
 const warehouse=session.snapshot(0).entities.find(e=>e.side===0&&e.type==="stockpile");
 expandAtEdge(session,warehouse);
 const cp=session.checkpoint();
 const stock=cp.sides[0].economy.logistics.storages.find(s=>s.id===warehouse.id);
 const module=cp.entities.find(e=>e.storageParentId===warehouse.id);
 const remoteWarehouse=structuredClone(stock);
 const remoteId="e"+(++cp.serial);
 const sourceSite=cp.entities.find(e=>e.id===warehouse.id);
 cp.entities.push({...sourceSite,id:remoteId,x:3200,y:3200,construction:{storageId:remoteId}});
 cp.sides[0].economy.logistics.storages.push({...remoteWarehouse,id:remoteId,x:3200,y:3200,inventory:{}});
 const stack=RESOURCE_DEFINITIONS.wood.stackSize;
 stock.inventory={wood:200*stack};
 module.health=0;
 const restored=restoreGameSession(cp,0);
 restored.advance(100,["a","b"]);
 const after=restored.checkpoint();
 const remaining=after.sides[0].economy.logistics.storages;
 assert.equal(remaining.find(s=>s.id===warehouse.id).capacitySlots,100);
 assert.equal(remaining.find(s=>s.id===warehouse.id).inventory.wood,100*stack);
 assert.equal(remaining.find(s=>s.id===remoteId).inventory.wood,undefined);
 assert.ok(!after.entities.some(e=>e.id===module.id));
 assert.ok(!after.changes.some(([,t])=>t.structureId===module.id));
});

test("warehouse extension must touch an existing edge, cannot overlap, and chains remain connected",()=>{
 const s=createGameSession(players,0),parent=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="stockpile"),before=s.checkpoint();
 const corner={x:parent.x+(parent.width??parent.size)*25-12.5,y:parent.y+(parent.height??parent.size)*25-12.5};
 assert.throws(()=>s.command(0,{type:"expand-storage",building:parent.id,...corner}));
 assert.throws(()=>s.command(0,{type:"expand-storage",building:parent.id,x:parent.x,y:parent.y}));
 assert.deepEqual(s.checkpoint(),before);
 expandAtEdge(s,parent);
 const first=s.snapshot(0).entities.find(e=>e.storageParentId===parent.id);
 const rootPoints=new Set(storageExpansionPoints(parent,[parent]).map(p=>p.x+":"+p.y));
 let success=false;
 for(const p of storageExpansionPoints(parent,[first]))if(!rootPoints.has(p.x+":"+p.y)){
  try{s.command(0,{type:"expand-storage",building:parent.id,...p});success=true;break;}catch(e){if(e.status!==400)throw e;}
 }
 assert.ok(success,"extend from existing module");
 assert.equal(s.snapshot(0).players[0].economy.storages.find(e=>e.id===parent.id).capacitySlots,300);
 assert.throws(()=>s.command(0,{type:"demolish",building:first.id}),/dalsze moduły/);
});
test("legacy 25-slot module retains its capacity and undo after loading",()=>{
 const s=createGameSession(players,0),parent=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="stockpile");
 expandAtEdge(s,parent);const cp=s.checkpoint(),module=cp.entities.find(e=>e.storageParentId===parent.id);
 delete module.storageModuleSlots;
 cp.sides[0].economy.logistics.storages.find(e=>e.id===parent.id).capacitySlots=125;
 const r=restoreGameSession(cp,0);assert.equal(r.snapshot(0).players[0].economy.storages.find(e=>e.id===parent.id).capacitySlots,125);
 r.command(0,{type:"undo-build"});assert.equal(r.snapshot(0).players[0].economy.storages.find(e=>e.id===parent.id).capacitySlots,100);
});
