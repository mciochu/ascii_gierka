import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";
import {MATCH_BUILDINGS,canonicalBuildingId} from "../src/engine/game-definitions.ts";
import {validateBuild,wallLine} from "../src/engine/construction.ts";
import {createScenarioGrid,scenarioHunting} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario={id:"frontier-balanced",size:200,participants:2};
const base=createGameSession(players,0,{scenario}).checkpoint();
for(const side of base.sides){
 side.economy.gold=side.stock.gold=5000;
 for(const store of side.economy.logistics.storages){store.capacitySlots=1000;for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS))if(r.storage===store.type){store.inventory[id]=id==="wood"||id==="stone"?2000:20;side.stock[id]=store.inventory[id];}}
}
const hunting=scenarioHunting(scenario);
function fresh(){return restoreGameSession(base,0);}
function own(s,type){return s.snapshot(0).entities.filter(e=>e.side===0&&e.type===type);}
function preview(s,type,extra=()=>true){
 const cp=s.checkpoint(),grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]={...tile};
 const p=s.snapshot(0).players[0],keep=own(s,"keep")[0],anchor=worldToCell(grid,keep);
 for(let radius=2;radius<=26;radius++)for(let row=anchor.row-radius;row<=anchor.row+radius;row++)for(let col=anchor.col-radius;col<=anchor.col+radius;col++){
  if(Math.max(Math.abs(col-anchor.col),Math.abs(row-anchor.row))!==radius)continue;
  const point=worldPositionForCell(grid,col,row);if(!point||!extra(point))continue;
  const result=validateBuild(grid,cp.entities,{team:"player",stock:p.stock,worksites:p.economy.worksites},hunting,type,point.x,point.y);
  if(result.ok)return {point,result};
 }
 assert.fail("No valid location for "+type);
}
function build(s,type,extra){
 const {point,result}=preview(s,type,extra),before=new Set(own(s,type).map(e=>e.id));s.command(0,{type:"build",building:type,...point});
 const entity=own(s,type).find(e=>!before.has(e.id));assert.ok(entity,type);
 if(result.footprint){const cp=s.checkpoint(),e=cp.entities.find(e=>e.id===entity.id);assert.equal(e.footprintCol,result.footprint.col);assert.equal(e.footprintRow,result.footprint.row);assert.equal(e.footprintWidth,result.footprint.width);assert.equal(e.footprintHeight,result.footprint.height);}
 return {entity,point};
}
function dugMoat(s){
 const spears=own(s,"spearmen");const {entity}=build(s,"moat-plan",p=>Math.hypot(p.x-spears[0].x,p.y-spears[0].y)<250);
 s.command(0,{type:"moat",ids:spears.map(e=>e.id),building:entity.id,mode:"dig"});
 for(let i=1;i<=400;i++){
  s.advance(i*100,["a","b"]);const moat=own(s,"moat").find(m=>m.id===entity.id);
  if(!moat)continue;
  const keep=own(s,"keep")[0],units=s.snapshot(0).entities.filter(e=>e.side===0&&e.kind==="unit"&&Math.hypot(e.x-moat.x,e.y-moat.y)<80);
  if(units.length)s.command(0,{type:"move",ids:units.map(e=>e.id),x:keep.x+175,y:keep.y+175});
  for(let j=i+1;j<=i+250;j++){
   s.advance(j*100,["a","b"]);
   if(!s.snapshot(0).entities.some(e=>e.kind==="unit"&&Math.hypot(e.x-moat.x,e.y-moat.y)<38))return moat;
  }
  assert.fail("workers did not leave bridge site");
 }
 assert.fail("moat digging did not complete");
}
for(const item of BUILD_CATEGORIES.flatMap(c=>c.items)){
 const type=canonicalBuildingId(item.id);
 test("catalog lifecycle: "+item.id,()=>{
  let s=fresh();
  if(type==="ox-tether")build(s,"quarry");
  if(type==="stairs"||type==="crenellations")build(s,"wall-high");
  if(type==="bridge"||type==="drawbridge"){
   const moat=dugMoat(s);s=restoreGameSession(s.checkpoint(),0);
   const stock=s.snapshot(0).players[0].stock;s.command(0,{type:"build",building:type,x:moat.x,y:moat.y});
   assert.equal(own(s,type).length,1);assert.equal(s.snapshot(0).players[0].stock.wood,stock.wood-MATCH_BUILDINGS[type].wood);
   s.command(0,{type:"demolish",building:own(s,type)[0].id});assert.equal(own(s,"moat").length,1);return;
  }
  if(type==="crenellations"){
   const wall=own(s,"wall-high")[0],stock=s.snapshot(0).players[0].stock.stone;
   s.command(0,{type:"build",building:type,x:wall.x,y:wall.y});
   assert.equal(own(s,"wall-high")[0].maxHp,wall.maxHp+100);assert.equal(s.snapshot(0).players[0].stock.stone,stock-5);
   assert.throws(()=>s.command(0,{type:"build",building:type,x:wall.x,y:wall.y}));return;
  }
  const before=s.snapshot(0),{entity,point}=build(s,type),rule=MATCH_BUILDINGS[type],after=s.snapshot(0),cp=s.checkpoint();
  for(const key of ["wood","stone","gold"])assert.equal(after.players[0].stock[key],before.players[0].stock[key]-rule[key],type+" "+key);
  if(type==="tar-pit")assert.equal(after.players[0].stock.pitch,before.players[0].stock.pitch-1);
  assert.equal(after.entities.find(e=>e.id===entity.id).hp,rule.hp);
  assert.throws(()=>s.command(0,{type:"build",building:type,...point}));
  assert.throws(()=>s.command(1,{type:"demolish",building:entity.id}));
  assert.deepEqual(restoreGameSession(cp,0).snapshot(0),after);
  const damaged=structuredClone(cp);damaged.entities.find(e=>e.id===entity.id).health=Math.floor(rule.hp/2);
  if(rule.hp>=2){const r=restoreGameSession(damaged,0);r.command(0,{type:"repair",building:entity.id});assert.equal(r.snapshot(0).entities.find(e=>e.id===entity.id).hp,rule.hp);}
  const destroyed=structuredClone(cp);destroyed.entities.find(e=>e.id===entity.id).health=0;
  const r=restoreGameSession(destroyed,0);r.advance(100,["a","b"]);
  assert.ok(!r.snapshot(0).entities.some(e=>e.id===entity.id));
  const saved=r.checkpoint();assert.ok(!saved.changes.some(([,tile])=>tile.structureId===entity.id||tile.fortificationId===entity.id));assert.ok(!saved.sides[0].economy.worksites.some(w=>w.id===entity.id));
  s.command(0,{type:"demolish",building:entity.id});assert.ok(!s.snapshot(0).entities.some(e=>e.id===entity.id));
 });
}
test("a single wall-line command charges each actually placed cell and uses a contiguous path",()=>{
 const s=fresh(),{point}=preview(s,"wall-low",p=>p.x>900&&p.x<1100&&p.y>500&&p.y<650),grid=createScenarioGrid(scenario);
 const path=wallLine(grid,point,{x:point.x+75,y:point.y+50});assert.equal(path.length,6);
 for(let i=1;i<path.length;i++)assert.equal(Math.abs(path[i].x-path[i-1].x)+Math.abs(path[i].y-path[i-1].y),25);
 const before=s.snapshot(0).players[0].stock;s.command(0,{type:"build-line",building:"wall-low",start:point,end:path.at(-1)});
 const count=own(s,"wall-low").length;assert.ok(count>0&&count<=6);assert.equal(s.snapshot(0).players[0].stock.stone,before.stone-count*MATCH_BUILDINGS["wall-low"].stone);
});
