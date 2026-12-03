import test from "node:test";
import assert from "node:assert/strict";
import {storageStacks,reconcileStorageSlots,depositResource,withdrawResource,reserveStorage,storageCommittedSlots,consumeFood,getFoodTypes,storageUsedSlots,storageTransferLeg} from "../src/engine/logistics.ts";
import {storageVisual,storageVisualKey} from "../src/engine/storage-visuals.ts";
import {cameraBuildingSurfaces} from "../src/engine/building-geometry.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
const store=(type,capacity,inventory)=>({id:"s",type,x:100,y:100,layoutVersion:2,capacitySlots:capacity,moduleCount:0,inventory,modules:[{id:"s",x:100,y:100,width:4,height:4,capacity}]});
test("four physical stacks handle capacities and reserve incoming batches without overflow",()=>{
 const s=store("stockpile",4,{wood:49,stone:48,iron:48});reconcileStorageSlots(s);assert.equal(storageUsedSlots(s),4);
 assert.equal(depositResource(s,"wheat",1),0);assert.equal(depositResource(s,"wood",48),47);
 assert.equal(storageStacks(s).length,4);const prior=storageStacks(s).filter(s=>s.resource==="stone").map(s=>s.slot);
 withdrawResource(s,"wood",96);reconcileStorageSlots(s);assert.deepEqual(storageStacks(s).filter(s=>s.resource==="stone").map(s=>s.slot),prior);
 assert.equal(reserveStorage(s,"a","output",[{resource:"wheat",amount:64}]),true);
 assert.equal(reserveStorage(s,"b","output",[{resource:"beer",amount:1}]),false);assert.equal(storageCommittedSlots(s),4);
});
test("granary counts fractional food exactly and protected products are not consumed",()=>{
 const s=store("granary",250,{apples:249.5});assert.equal(depositResource(s,"bread",1),.5);assert.equal(storageUsedSlots(s),250);assert.equal(depositResource(s,"meat",1),0);
 const l={storages:[s],foodDisabled:["apples"]};assert.equal(getFoodTypes(l),1);assert.equal(consumeFood(l,3),.5);assert.equal(s.inventory.apples,249.5);
});
test("storage art grows with inventory, and roof cutaway stays valid in all views",()=>{
 for(const type of ["stockpile","granary","armory"]){
  const res=type==="stockpile"?"wood":type==="granary"?"apples":"sword",s=store(type,type==="stockpile"?4:type==="granary"?250:50,{[res]:1});
  const low=storageVisual(type,4,4,s,storageStacks(s),true);s.inventory[res]=type==="stockpile"?48:s.capacitySlots;
  const high=storageVisual(type,4,4,s,storageStacks(s),true);
  assert.ok(high.surfaces.length>low.surfaces.length,type);
  for(let q=0;q<4;q++)for(const flat of [false,true])assert.ok(cameraBuildingSurfaces(high,flat,q).every(f=>f.vertices.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z))));
  assert.equal(high.platforms.length,0);
 }
});
test("food protection is authoritative, validates ownership and survives checkpoints",()=>{
 const s=createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0),g=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="granary");
 assert.throws(()=>s.command(1,{type:"set-food-enabled",building:g.id,resource:"apples",enabled:false}),{status:403});
 s.command(0,{type:"set-food-enabled",building:g.id,resource:"apples",enabled:false});assert.deepEqual(s.snapshot(0).players[0].economy.foodDisabled,["apples"]);
 const r=restoreGameSession(s.checkpoint(),0);assert.deepEqual(r.snapshot(0),s.snapshot(0));
 r.command(0,{type:"set-food-enabled",building:g.id,resource:"apples",enabled:true});assert.deepEqual(r.snapshot(0).players[0].economy.foodDisabled,[]);
});

test("a delivery spanning two bays is split at the exact remaining capacity",()=>{
 const s=store("stockpile",4,{wood:46});reconcileStorageSlots(s);
 assert.ok(reserveStorage(s,"a","output",[{resource:"wood",amount:8}]));
 const first=storageTransferLeg(s,"a");assert.equal(first.stack.slot,0);assert.equal(first.amount,2);
 delete s.reservations.a;assert.equal(depositResource(s,"wood",2),2);reconcileStorageSlots(s);
 assert.ok(reserveStorage(s,"a","output",[{resource:"wood",amount:6}]));
 const second=storageTransferLeg(s,"a");assert.equal(second.stack.slot,1);assert.equal(second.amount,6);
 delete s.reservations.a;depositResource(s,"wood",6);reconcileStorageSlots(s);
 assert.deepEqual(storageStacks(s).map(x=>x.amount),[48,6]);
 assert.ok(reserveStorage(s,"b","input",[{resource:"wood",amount:8}]));
 assert.equal(storageTransferLeg(s,"b").stack.slot,1);assert.equal(storageTransferLeg(s,"b").amount,6);
});

test("stockpile goods remain within their bay, with cut timber ends and subtle stone paving",async()=>{
 const {architecturalGeometry}=await import("../src/engine/building-models.ts");
 const {stockpileBayCenter}=await import("../src/engine/storage-layout.ts");
 for(const n of [4,5]){
  const base=architecturalGeometry("stockpile",n,n);
  assert.ok(base.surfaces.filter(s=>s.kind==="foundation").length>n*n);
  for(const [slot,resource] of ["wood","stone","iron","wheat"].entries()){
   const p=stockpileBayCenter(n,n,slot),model=storageVisual("stockpile",n,n,{x:0,y:0},[{moduleId:"s",slot,resource,amount:48,maximum:48,...p}]);
   const goods=model.surfaces.slice(base.surfaces.length);
   const half=Math.floor((n-1)/2)*12.5;
   assert.ok(goods.length>10);
   assert.ok(goods.every(s=>s.vertices.every(v=>Math.abs(v.x-p.x)<=half+.01&&Math.abs(v.y-p.y)<=half+.01)),resource);
   if(resource==="wood")assert.ok(goods.some(s=>s.vertices.length===8&&s.normal?.x===1));
   for(let q=0;q<4;q++)assert.ok(cameraBuildingSurfaces(model,false,q).some(s=>s.vertices.some(v=>v.z>2)));
  }
 }
});

test("legacy imported-map stock is rendered in separate bays, never across the walkway",async()=>{
 const {initializeMapOne}=await import("../src/maps/map-01.ts");
 const {architecturalGeometry}=await import("../src/engine/building-models.ts");
 const {stockpileBayCenter}=await import("../src/engine/storage-layout.ts");
 await initializeMapOne();
 const s=createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0,{scenario:{id:"imported-map-one",size:200,participants:2}});
 const view=s.snapshot(0),root=view.entities.find(e=>e.side===0&&e.type==="stockpile"),store=view.players[0].economy.storages.find(w=>w.id===root.id);
 const stacks=store.stacks.filter(x=>x.moduleId===root.id);
 const m=storageVisual("stockpile",root.width,root.height,root,stacks);
 const base=architecturalGeometry("stockpile",root.width,root.height);
 const bayHalf=Math.floor((root.width-1)/2)*12.5;
 const centers=Array.from({length:4},(_,i)=>stockpileBayCenter(root.width,root.height,i));
 assert.ok(m.surfaces.slice(base.surfaces.length).every(s=>s.vertices.every(v=>centers.some(c=>Math.abs(v.x-c.x)<=bayHalf+.01&&Math.abs(v.y-c.y)<=bayHalf+.01))));
 assert.equal(view.players[0].stock.wood,340);assert.equal(view.players[0].stock.stone,210);
});

test("each whole unit changes the cached stockpile geometry, including the last partial piece",async()=>{
 const {stockpileBayCenter}=await import("../src/engine/storage-layout.ts");
 for(const resource of ["wood","stone","iron","wheat","flour","hops","beer","pitch"]){
  const max=["wood","stone","iron"].includes(resource)?48:["wheat","flour"].includes(resource)?32:16;
  const stack={moduleId:"s",slot:0,resource,amount:0,maximum:max,...stockpileBayCenter(5,5,0)};
  const keys=new Set(),shapes=new Set();
  for(let n=0;n<=max;n++){
   stack.amount=n;
   keys.add(storageVisualKey("stockpile",5,5,[stack]));
   shapes.add(JSON.stringify(storageVisual("stockpile",5,5,{x:0,y:0},[stack]).surfaces));
  }
  assert.equal(keys.size,max+1,resource);assert.equal(shapes.size,max+1,resource);
 }
});
test("live shared session snapshots grow and shrink stockpile graphics after real market transactions",()=>{
 const s=createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0),keep=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="keep");
 let market;for(let dy=-375;dy<=375&&!market;dy+=50)for(let dx=-375;dx<=375&&!market;dx+=50){
  try{s.command(0,{type:"build",building:"market",x:keep.x+dx,y:keep.y+dy});market=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="market");}catch(e){if(e.status!==400)throw e;}
 }
 assert.ok(market);
 const visual=()=>{
  const snap=s.snapshot(0),store=snap.players[0].economy.storages.find(w=>w.stacks.some(x=>x.resource==="wood")),stacks=store.stacks.filter(x=>x.resource==="wood");
  assert.equal(stacks.reduce((n,x)=>n+x.amount,0),snap.players[0].stock.wood);
  return JSON.stringify(store.modules.map(m=>storageVisualKey("stockpile",m.width,m.height,store.stacks.filter(x=>x.moduleId===m.id))));
 };
 const before=visual(),wood=s.snapshot(0).players[0].stock.wood;
 s.command(0,{type:"trade",building:market.id,resource:"wood",quantity:1,direction:"buy"});
 assert.equal(s.snapshot(0).players[0].stock.wood,wood+1);assert.notEqual(visual(),before);
 s.command(0,{type:"trade",building:market.id,resource:"wood",quantity:1,direction:"sell"});
 assert.equal(s.snapshot(0).players[0].stock.wood,wood);assert.equal(visual(),before);
});
