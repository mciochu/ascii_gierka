import {stockpileBaySize,stockpileAisle} from "../src/engine/storage-layout.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {expandAtEdge} from "./helpers/storage-expansion.mjs";
import {storageExpansionPoints,stockpilePassagesTouch} from "../src/engine/construction.ts";
import {storageModuleCapacity,storageBuildCost,storageStackSize,storageStacks,storageUsedSlots} from "../src/engine/logistics.ts";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldToCell,tileAt} from "../src/engine/grid.ts";
import {storageAccessPoints} from "../src/engine/civilian-world.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
const store=(s,id)=>s.snapshot(0).players[0].economy.storages.find(e=>e.id===id);
const moduleIds=(s,id)=>s.snapshot(0).entities.filter(e=>e.storageParentId===id).map(e=>e.id);
for(const type of ["stockpile","granary","armory"])test("physical "+type+" module has full footprint and correct capacity and price; undo and save",()=>{
 const s=createGameSession(players,0),a=s.snapshot(0),root=a.entities.find(e=>e.side===0&&e.type===type),old=moduleIds(s,root.id),capacity=store(s,root.id).capacitySlots;
 assert.throws(()=>s.command(1,{type:"expand-storage",building:root.id}),{status:403});
 assert.throws(()=>s.command(0,{type:"expand-storage",building:root.id}),/Wskaż miejsce/);
 const point=expandAtEdge(s,root),b=s.snapshot(0),m=b.entities.find(e=>e.storageParentId===root.id&&!old.includes(e.id));
 assert.ok(m);assert.equal(m.type,type+"-module");assert.equal(m.width,root.width);assert.equal(m.height,root.height);assert.equal(m.storageModuleSlots,storageModuleCapacity(type));
 assert.equal(m.x,(Math.floor(point.x/25)-Math.floor((m.width-1)/2)+m.width/2)*25);
 assert.equal(m.y,(Math.floor(point.y/25)-Math.floor((m.height-1)/2)+m.height/2)*25);
 assert.equal(b.players[0].stock.wood,a.players[0].stock.wood-storageBuildCost(type).wood);assert.equal(b.players[0].stock.stone,a.players[0].stock.stone);
 assert.equal(store(s,root.id).capacitySlots,capacity+storageModuleCapacity(type));
 const r=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);assert.deepEqual(r.snapshot(0),b);
 r.command(0,{type:"undo-build"});assert.deepEqual(moduleIds(r,root.id),old);assert.deepEqual(r.snapshot(0).players[0].stock,a.players[0].stock);assert.equal(store(r,root.id).capacitySlots,capacity);
});
test("initial stockpile retains all resources, four physical stacks per module and connected aisles",()=>{
 const s=createGameSession(players,0),cp=s.checkpoint(),root=cp.entities.find(e=>e.side===0&&e.type==="stockpile"),storage=cp.sides[0].economy.logistics.storages.find(e=>e.id===root.id);
 assert.equal(storage.layoutVersion,2);assert.equal(storage.capacitySlots,16);assert.equal(storage.inventory.wood,340);assert.equal(storage.inventory.stone,210);assert.equal(storage.modules.length,4);assert.equal(storageUsedSlots(storage),13);
 const stacks=storageStacks(storage);assert.equal(stacks.length,13);
 assert.equal(stacks.filter(s=>s.resource==="wood").reduce((n,s)=>n+s.amount,0),340);
 assert.equal(stacks.filter(s=>s.resource==="stone").reduce((n,s)=>n+s.amount,0),210);
 const grid=createScenarioGrid(cp.scenario);for(const [i,t] of cp.changes)grid.tiles[i]={...t};
 assert.ok(stacks.every(s=>worldToCell(grid,s).structureId===s.moduleId&&!worldToCell(grid,s).walkable));
 const modules=cp.entities.filter(e=>e.id===root.id||e.storageParentId===root.id),connected=[root];
 for(let i=0;i<connected.length;i++)for(const m of modules)if(!connected.includes(m)&&stockpilePassagesTouch(m,connected[i]))connected.push(m);
 assert.equal(connected.length,modules.length);
 for(const m of modules){const cells=[];for(let y=0;y<m.footprintHeight;y++)for(let x=0;x<m.footprintWidth;x++)cells.push(tileAt(grid,m.footprintCol+x,m.footprintRow+y));const b=stockpileBaySize(m.footprintWidth,m.footprintHeight);assert.equal(cells.filter(t=>!t.walkable).length,4*b.width*b.height);for(const t of cells)assert.equal(t.walkable,stockpileAisle(m.footprintWidth,m.footprintHeight,t.col-m.footprintCol,t.row-m.footprintRow));assert.ok(cells.every(t=>!t.buildable));}
 storage.reservations={test:{direction:"input",items:[{resource:"wood",amount:1}]}};
 const points=storageAccessPoints(grid,storage,"test",root);assert.ok(points.length);assert.ok(points.every(p=>worldToCell(grid,p).walkable&&modules.some(m=>m.id===worldToCell(grid,p).structureId)));
});
test("combat destruction removes the destroyed physical goods, not unrelated stocks",()=>{
 const s=createGameSession(players,0),root=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="stockpile");
 expandAtEdge(s,root);const cp=s.checkpoint(),storage=cp.sides[0].economy.logistics.storages.find(e=>e.id===root.id),m=cp.entities.find(e=>e.id===cp.sides[0].buildHistory.at(-1));
 const max=storageStackSize(storage,"wood");storage.inventory={wood:storage.capacitySlots*max};delete storage.slotOrder;
 m.health=0;
 const r=restoreGameSession(cp,0);r.advance(100,["a","b"]);const after=store(r,root.id);
 assert.equal(after.capacitySlots,storage.capacitySlots-4);assert.equal(after.inventory.wood,(storage.capacitySlots-4)*max);
 assert.ok(!r.snapshot(0).entities.some(e=>e.id===m.id));assert.ok(!r.checkpoint().changes.some(([,t])=>t.structureId===m.id));
});
test("new modules cannot overlap or be placed far away and can connect to existing modules",()=>{
 const s=createGameSession(players,0),root=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="stockpile"),before=s.checkpoint(),initial=moduleIds(s,root.id);
 assert.throws(()=>s.command(0,{type:"expand-storage",building:root.id,x:root.x,y:root.y}));
 assert.throws(()=>s.command(0,{type:"expand-storage",building:root.id,x:root.x+500,y:root.y+500}));
 assert.deepEqual(s.checkpoint(),before);
 expandAtEdge(s,root);const m=s.snapshot(0).entities.find(e=>e.storageParentId===root.id&&!initial.includes(e.id));
 const roots=new Set(storageExpansionPoints(root,[root]).map(p=>p.x+":"+p.y));
 let ok=false;
 for(const p of storageExpansionPoints(root,[m]))if(!roots.has(p.x+":"+p.y)){try{s.command(0,{type:"expand-storage",building:root.id,...p});ok=true;break;}catch(e){if(e.status!==400)throw e;}}
 assert.ok(ok);assert.equal(store(s,root.id).capacitySlots,24);
});
test("legacy capacity and paid expansion refund are retained without deleting goods",()=>{
 const s=createGameSession(players,0),root=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="granary");expandAtEdge(s,root);
 const cp=s.checkpoint(),m=cp.entities.find(e=>e.storageParentId===root.id),storage=cp.sides[0].economy.logistics.storages.find(e=>e.id===root.id);
 delete storage.layoutVersion;delete storage.modules;delete storage.slotOrder;delete m.storageModuleSlots;delete m.storagePrice;storage.capacitySlots=125;
 const r=restoreGameSession(cp,0);assert.equal(store(r,root.id).capacitySlots,125);
 r.command(0,{type:"undo-build"});assert.equal(store(r,root.id).capacitySlots,100);
});
