import test from "node:test";
import assert from "node:assert/strict";
import {createMatch} from "../bin/match.mjs";
import {MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS} from "../src/multiplayer/rules.ts";
import {PRODUCTION_RECIPES,STAGE4_BUILD_COSTS,productionBatch,marketQuote,PRODUCTION_VARIANTS} from "../src/engine/economy-rules.ts";
import {PRODUCTION_RECIPES as singleRecipes,STAGE4_BUILD_COSTS as singleCosts} from "../src/engine/logistics.ts";
import {buildingFootprintForId} from "../src/engine/placement.ts";
import {RECRUITMENT_RECIPES} from "../src/engine/warfare.ts";
import {FORTIFICATION_COSTS} from "../src/engine/fortifications.ts";
test("single player and network use identical production objects, variants, costs and footprints",()=>{
 assert.equal(singleRecipes,PRODUCTION_RECIPES);assert.equal(singleCosts,STAGE4_BUILD_COSTS);assert.equal(OUTPUT_VARIANTS,PRODUCTION_VARIANTS);
 for(const [id,r] of Object.entries(PRODUCTION_RECIPES)){
  const b=MATCH_BUILDINGS[id];assert.equal(b.production,id);assert.deepEqual({wood:b.wood,stone:b.stone,gold:b.gold},STAGE4_BUILD_COSTS[id]);
  assert.deepEqual({width:b.width,height:b.height},buildingFootprintForId(id));assert.ok(r.cycleSeconds>0);
 }
 for(const [id,r] of Object.entries(MATCH_UNITS)){const {glyph,...rest}=r;assert.ok(glyph);assert.deepEqual(rest,RECRUITMENT_RECIPES[id]);}
 for(const id of ["wall-high","wall-low","gate-small","gate-large"]){const b=MATCH_BUILDINGS[id];assert.deepEqual({wood:b.wood,stone:b.stone,gold:b.gold},FORTIFICATION_COSTS[id]);}
 assert.deepEqual(productionBatch("dairy-farm",3),[{resource:"cheese",amount:2},{resource:"cows",amount:1}]);
 assert.deepEqual(productionBatch("bowyer",1,"crossbow"),[{resource:"crossbow",amount:1}]);assert.equal(marketQuote("wood",5,"buy"),60);
});
test("network economy really completes batches, accounts for workers, pays recruitment and validates gates/trade",()=>{
 const m=createMatch([{id:"a",nick:"A"},{id:"b",nick:"B"}],0);
 const a=m.snapshot(0),keep=a.entities.find(e=>e.side===0&&e.type==="keep");
 const advance=(from,to)=>{for(let i=from;i<=to;i++)m.advance(i*100,["a","b"]);};
 function build(type){for(let dy=-500;dy<=500;dy+=50)for(let dx=-500;dx<=500;dx+=50){try{m.command(0,{type:"build",building:type,x:keep.x+dx,y:keep.y+dy});return m.snapshot(0).entities.filter(e=>e.side===0&&e.type===type).at(-1);}catch{}}throw Error("Cannot place "+type);}
 const bowyer=build("bowyer");m.command(0,{type:"output",building:bowyer.id,resource:"crossbow"});
 const before=m.snapshot(0);advance(1,1200);
 const after=m.snapshot(0),opponent=m.snapshot(1);
 assert.ok(after.players[0].stock.crossbow>before.players[0].stock.crossbow,"physical deliveries completed");
 assert.ok(after.players[0].employed>=3);assert.equal(after.entities.find(e=>e.id===bowyer.id).workers,1);
 assert.equal(opponent.entities.find(e=>e.id===bowyer.id).workers,undefined);
 const gate=build("gate-small");m.command(0,{type:"gate",building:gate.id});assert.equal(m.snapshot(1).entities.find(e=>e.id===gate.id).gateOpen,true);
 assert.throws(()=>m.command(1,{type:"gate",building:gate.id}),{status:403});
 const market=build("market"),gold=m.snapshot(0).players[0].stock.gold;
 const wood=m.snapshot(0).players[0].stock.wood;m.command(0,{type:"trade",building:market.id,resource:"wood",quantity:5,direction:"buy"});
 assert.equal(m.snapshot(0).players[0].stock.gold,gold-marketQuote("wood",5,"buy"));assert.equal(m.snapshot(0).players[0].stock.wood,wood+5);
 assert.equal(m.snapshot(1).players[0].stock.gold,0);assert.equal(m.snapshot(1).players[0].stock.wood,0);
 assert.throws(()=>m.command(1,{type:"trade",building:market.id,resource:"wood",quantity:5,direction:"buy"}));
});
