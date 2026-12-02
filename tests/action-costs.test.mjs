import test from "node:test";
import assert from "node:assert/strict";
import {buildingCost,recruitCost,repairCost,costRows,shortageMessage,affordableCount} from "../src/engine/action-costs.ts";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";
import {MATCH_BUILDINGS,MATCH_UNITS,createMatchStock,canonicalBuildingId} from "../src/engine/game-definitions.ts";
import {RESOURCE_ICONS,UNIT_ICONS} from "../src/ui/hud-icons.ts";
import {SIEGE_MACHINES} from "../src/engine/siege.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
const zero=Object.fromEntries(Object.keys(createMatchStock()).map(k=>[k,0]));
test("every buildable catalog entry derives price and precise shortage from shared rules",()=>{
 for(const item of BUILD_CATEGORIES.flatMap(c=>c.items)){
  const price=buildingCost(item.id);assert.ok(price,item.id);
  const rule=MATCH_BUILDINGS[canonicalBuildingId(item.id)];for(const k of ["wood","stone","gold"])assert.equal(price[k],rule[k]);
  const rows=costRows(price,zero);assert.ok(rows.every(r=>r.required===r.missing));
  const funded={...zero,...price};assert.equal(shortageMessage(price,funded),"");
  for(const row of rows){const poor={...funded,[row.resource]:row.required-1};assert.equal(costRows(price,poor).find(r=>r.resource===row.resource).missing,1);assert.ok(shortageMessage(price,poor));}
  assert.equal(affordableCount(price,funded,1),1);
 }
 assert.equal(buildingCost("keep"),null);assert.equal(buildingCost("tar-pit").pitch,1);
});
test("all units and resources have explicit distinct SVG paths and all recruitment costs include equipment",()=>{
 for(const [id,r] of Object.entries(MATCH_UNITS)){assert.ok(UNIT_ICONS[id],id);const cost=recruitCost(id);assert.equal(cost.gold,r.goldCost);for(const resource of r.requirements)assert.equal(cost[resource],1);}
 assert.equal(recruitCost("knights").horse,1);
 for(const id of Object.keys(SIEGE_MACHINES))assert.ok(UNIT_ICONS[id],id);
 for(const id of Object.keys(zero))assert.ok(RESOURCE_ICONS[id],id);
 for(const registry of [UNIT_ICONS,RESOURCE_ICONS])assert.equal(new Set(Object.values(registry)).size,Object.keys(registry).length);
 assert.ok(repairCost("keep",500,1000).stone>0);
});
test("failed authoritative build reports missing resources and does not debit stock",()=>{
 const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario={id:"frontier-balanced",size:200,participants:2};
 const cp=createGameSession(players,0,{scenario}).checkpoint(),side=cp.sides[0];
 side.economy.gold=0;side.stock.gold=0;for(const store of side.economy.logistics.storages)store.inventory={};for(const k of Object.keys(side.stock))side.stock[k]=0;
 const s=restoreGameSession(cp,0),before=s.snapshot(0),keep=before.entities.find(e=>e.side===0&&e.type==="keep");
 assert.throws(()=>s.command(0,{type:"build",building:"barracks",x:keep.x+175,y:keep.y}),/Brakuje:/);
 assert.deepEqual(s.snapshot(0).players[0].stock,before.players[0].stock);
});
test("bulk recruitment charges only successful units and respects available idle population",()=>{
 const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario={id:"frontier-balanced",size:200,participants:2};
 const s=createGameSession(players,0,{scenario}),before=s.snapshot(0),b=before.entities.find(e=>e.side===0&&e.type==="barracks");
 assert.ok(b);const id="archers",price=recruitCost(id);
 assert.throws(()=>s.command(0,{type:"recruit",building:b.id,unit:id,quantity:65}));
 s.command(0,{type:"recruit",building:b.id,unit:id,quantity:5});
 const after=s.snapshot(0),count=after.entities.filter(e=>e.side===0&&e.type===id).length-before.entities.filter(e=>e.side===0&&e.type===id).length;
 assert.ok(count>=1&&count<=5);assert.equal(before.players[0].stock.gold-after.players[0].stock.gold,count*price.gold);assert.equal(before.players[0].stock.bow-after.players[0].stock.bow,count);
});
test("building warning state only exposes own structures and prioritizes fire",async()=>{
 const {buildingNotices}=await import("../src/ui/building-status.ts");
 const e={id:"own",side:0,kind:"building",type:"woodcutter",x:112.5,y:112.5,hp:100,maxHp:100,size:1};
 const view={self:0,players:[{economy:{worksites:[{id:"own",workers:0,requiredWorkers:1,enabled:true}],storages:[]}}],entities:[e,{...e,id:"enemy",side:1}],fires:[{col:4,row:4,intensity:25}]};
 assert.deepEqual(buildingNotices(view).map(n=>[n.id,n.text]),[["own","Pożar"]]);
 view.fires=[];assert.equal(buildingNotices(view)[0].text,"Brak pracowników: 1");
});

test("garrison occupancy alone never adds a map badge; real building warnings remain",async()=>{
 const {buildingNotices}=await import("../src/ui/building-status.ts");
 for(const type of ["keep","tower-square","wall-high"]){
  const e={id:"fort",side:0,kind:"building",type,x:112.5,y:112.5,hp:100,maxHp:100,size:1};
  const u={id:"soldier",side:0,kind:"unit",garrisonId:e.id,platformId:e.id+":roof",heightZ:75};
  const view={self:0,players:[{}],entities:[e,u],fires:[]};
  assert.deepEqual(buildingNotices(view),[]);
  e.hp=40;assert.equal(buildingNotices(view)[0].text,"Poważne uszkodzenie");
  view.fires=[{col:4,row:4,intensity:25}];assert.equal(buildingNotices(view)[0].text,"Pożar");
 }
});

test("building warnings stay in HUD without a map badge layer or frame updates",async()=>{
 const {readFileSync}=await import("node:fs");
 const main=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
 const css=readFileSync(new URL("../src/interface.css",import.meta.url),"utf8");
 assert.doesNotMatch(main,/renderBuildingNotices|noticeLayer|noticeNodes|noticeRefresh/);
 assert.doesNotMatch(css,/\.building-notices?\b/);
 assert.match(main,/warningButton.onclick/);
 assert.match(main,/notices=buildingNotices/);
});
