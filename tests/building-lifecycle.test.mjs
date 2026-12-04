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
 for(const store of side.economy.logistics.storages){// The lifecycle fixture intentionally grants an oversized legacy warehouse; real v2 capacities are tested separately.
 store.capacitySlots=1000;delete store.layoutVersion;delete store.modules;delete store.slotOrder;for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS))if(r.storage===store.type){store.inventory[id]=id==="wood"||id==="stone"?2000:20;side.stock[id]=store.inventory[id];}}
}
const hunting=scenarioHunting(scenario);
function fresh(){return restoreGameSession(base,0);}
function own(s,type){return s.snapshot(0).entities.filter(e=>e.side===0&&e.type===type);}
function preview(s,type,extra=()=>true){
 const cp=s.checkpoint(),grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]={...tile};
 const p=s.snapshot(0).players[0],keep=own(s,"keep")[0],anchor=worldToCell(grid,keep);
 const civilians=cp.sides.flatMap(side=>side.economy.villagers);
 for(let radius=2;radius<=26;radius++)for(let row=anchor.row-radius;row<=anchor.row+radius;row++)for(let col=anchor.col-radius;col<=anchor.col+radius;col++){
  if(Math.max(Math.abs(col-anchor.col),Math.abs(row-anchor.row))!==radius)continue;
  const point=worldPositionForCell(grid,col,row);if(!point||!extra(point))continue;
  const result=validateBuild(grid,cp.entities,{team:"player",stock:p.stock,worksites:p.economy.worksites,civilians},hunting,type,point.x,point.y);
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
  if(type==="stairs")build(s,"wall-high");
  if(type==="bridge"||type==="drawbridge"){
   const moat=dugMoat(s);s=restoreGameSession(s.checkpoint(),0);
   const stock=s.snapshot(0).players[0].stock;s.command(0,{type:"build",building:type,x:moat.x,y:moat.y});
   assert.equal(own(s,type).length,1);assert.equal(s.snapshot(0).players[0].stock.wood,stock.wood-MATCH_BUILDINGS[type].wood);
   s.command(0,{type:"demolish",building:own(s,type)[0].id});assert.equal(own(s,"moat").length,1);return;
  }
  const before=s.snapshot(0),{entity,point}=build(s,type),rule=MATCH_BUILDINGS[type],after=s.snapshot(0),cp=s.checkpoint();
  for(const key of ["wood","stone","gold"])assert.equal(after.players[0].stock[key],before.players[0].stock[key]-rule[key],type+" "+key);
  if(type==="tar-pit")assert.equal(after.players[0].stock.pitch,before.players[0].stock.pitch-1);
  assert.equal(after.entities.find(e=>e.id===entity.id).hp,rule.hp);
  if(type==="crenellations")assert.deepEqual({width:entity.width,height:entity.height,size:entity.size},{width:1,height:1,size:1});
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

test("blanki can be laid as a continuous wall line with one-cell segments",()=>{
 const s=fresh(),{point}=preview(s,"crenellations",p=>p.x>900&&p.x<1100&&p.y>500&&p.y<650),grid=createScenarioGrid(scenario);
 const path=wallLine(grid,point,{x:point.x+75,y:point.y+50});assert.equal(path.length,6);
 const before=s.snapshot(0).players[0].stock;s.command(0,{type:"build-line",building:"crenellations",start:point,end:path.at(-1)});
 const count=own(s,"crenellations").length;assert.ok(count>0&&count<=6);
 assert.equal(s.snapshot(0).players[0].stock.stone,before.stone-count*MATCH_BUILDINGS.crenellations.stone);
 for(let i=1;i<count;i++)assert.equal(Math.abs(own(s,"crenellations")[i].x-own(s,"crenellations")[i-1].x)+Math.abs(own(s,"crenellations")[i].y-own(s,"crenellations")[i-1].y),25);
});

test("keep repair is possible; losing it stops taxes and migration while the lord remains in play",()=>{
 let s=fresh();
 const keep=own(s,"keep")[0],population=s.snapshot(0).players[0].population;
 assert.throws(()=>s.command(0,{type:"demolish",building:keep.id}),{status:403});
 const cp=s.checkpoint();cp.entities.find(e=>e.id===keep.id).health=500;
 s=restoreGameSession(cp,0);
 s.command(0,{type:"repair",building:keep.id});
 assert.equal(own(s,"keep")[0].hp,keep.maxHp);
 s.command(0,{type:"set-tax",tax:"low"});
 const doomed=s.checkpoint();doomed.entities.find(e=>e.id===keep.id).health=0;
 s=restoreGameSession(doomed,0);
 for(let i=1;i<=650;i++)s.advance(i*100,["a","b"]);
 const p=s.snapshot(0).players[0];
 assert.equal(s.phase,"playing");assert.ok(own(s,"lord").length);
 assert.equal(p.population,population);
 assert.equal(p.stock.gold,doomed.sides[0].stock.gold);
 assert.ok(p.economy.report.monthlyHistory.every(m=>m.taxes===0));
 assert.throws(()=>s.command(0,{type:"set-tax",tax:"none"}),/donżon/);
});

test("stables have bounded horse stocks and pause, resume and checkpoint independent of the UI",()=>{
 let s=fresh();const stable=build(s,"stables").entity,barracks=own(s,"barracks")[0];
 s.command(0,{type:"recruit",building:barracks.id,unit:"knights",quantity:stable.specialStock});
 const horses=own(s,"stables")[0].specialStock;
 assert.equal(horses,0);
 assert.throws(()=>s.command(0,{type:"recruit",building:barracks.id,unit:"knights"}),/Koń/);
 s.command(0,{type:"set-worksite",building:stable.id,enabled:false});
 s=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);
 for(let i=1;i<=350;i++)s.advance(i*100,["a","b"]);
 assert.equal(own(s,"stables")[0].specialStock,horses);
 s.command(0,{type:"set-worksite",building:stable.id,enabled:true});
 for(let i=351;i<=655;i++)s.advance(i*100,["a","b"]);
 assert.equal(own(s,"stables")[0].specialStock,horses+1);
 s.command(0,{type:"recruit",building:barracks.id,unit:"knights"});
 assert.equal(own(s,"stables")[0].specialStock,0);
 assert.equal(own(s,"knights").length,stable.specialStock+1);
 s.command(0,{type:"demolish",building:stable.id});
 assert.equal(s.snapshot(0).players[0].stock.horse,0);
 assert.throws(()=>s.command(0,{type:"recruit",building:barracks.id,unit:"knights"}),/Koń/);
});

test("last market removal clears automated trade; two markets use one set of quotas",()=>{
 const s=fresh(),first=build(s,"market").entity,second=build(s,"market").entity;
 s.command(0,{type:"set-market-order",building:first.id,resource:"iron",buy:25});
 for(let i=1;i<=50;i++)s.advance(i*100,["a","b"]);
 assert.equal(s.snapshot(0).players[0].stock.iron,25);
 s.command(0,{type:"demolish",building:first.id});
 assert.equal(s.snapshot(0).players[0].economy.marketOrders.iron.buy,25);
 s.command(0,{type:"demolish",building:second.id});
 assert.deepEqual(s.snapshot(0).players[0].economy.marketOrders,{});
});

test("bridge collapse preserves the ditch and kills only ground occupants of that cell",()=>{
 let s=fresh();const moat=dugMoat(s);
 s.command(0,{type:"build",building:"bridge",x:moat.x,y:moat.y});
 const bridge=own(s,"bridge")[0];
 const cp=s.checkpoint(),victim=cp.entities.find(e=>e.side===0&&e.type==="spearmen");
 Object.assign(victim,{x:bridge.x,y:bridge.y,moveTarget:undefined,movementOrders:[],movementQueue:[]});
 cp.entities.find(e=>e.id===bridge.id).health=0;
 s=restoreGameSession(cp,0);s.advance(100,["a","b"]);
 assert.ok(!s.snapshot(0).entities.some(e=>e.id===victim.id));
 const tile=s.checkpoint().changes.find(([,tile])=>tile.fortificationId===moat.id)[1];
 assert.equal(tile.terrain,"moat");assert.equal(tile.walkable,false);
 assert.equal(own(s,"bridge").length,0);
});

test("quarry fills its local buffer, then an ox hauls enough stone for a wall",()=>{
 let s=fresh();
 const quarry=build(s,"quarry").entity;
 const cp=s.checkpoint();
 const economy=cp.sides[0].economy;
 for(const storage of economy.logistics.storages)delete storage.inventory.stone;
 cp.sides[0].stock.stone=0;
 s=restoreGameSession(cp,0);
 for(let i=1;i<=650;i++)s.advance(i*100,["a","b"]);
 const work=s.snapshot(0).players[0].economy.worksites.find(w=>w.id===quarry.id);
 assert.deepEqual(work.pendingOutputs,[{resource:"stone",amount:8}]);
 assert.equal(s.snapshot(0).players[0].stock.stone,0);
 build(s,"ox-tether",p=>Math.hypot(p.x-quarry.x,p.y-quarry.y)<150);
 let tick=651;
 while(tick<2000&&s.snapshot(0).players[0].stock.stone<12){s.advance(tick*100,["a","b"]);tick++;}
 const earned=s.snapshot(0).players[0].stock.stone;
 assert.ok(earned>=12);
 build(s,"wall-low");
 assert.equal(s.snapshot(0).players[0].stock.stone,earned-12);
});

test("metal comes from the mine, then smith and armourer equip a recruit without starting intermediates",()=>{
 let s=fresh();
 build(s,"iron-mine");build(s,"armourer");const smith=build(s,"blacksmith").entity,barracks=own(s,"barracks")[0];
 s.command(0,{type:"output",building:smith.id,resource:"sword"});
 const cp=s.checkpoint();
 for(const store of cp.sides[0].economy.logistics.storages)for(const resource of ["iron","sword","plateArmor"])delete store.inventory[resource];
 for(const resource of ["iron","sword","plateArmor"])cp.sides[0].stock[resource]=0;
 s=restoreGameSession(cp,0);
 const order={type:"recruit",building:barracks.id,unit:"swordsmen"};
 assert.throws(()=>s.command(0,order),/Brakuje/);
 for(let i=1;i<=2200;i++){
  s.advance(i*100,["a","b"]);
  if(i%10)continue;
  const {stock}=s.snapshot(0).players[0];
  if(stock.sword&&stock.plateArmor)break;
 }
 const start=s.snapshot(0).players[0].stock;
 assert.ok(start.sword>0&&start.plateArmor>0);
 s.command(0,order);
 assert.equal(own(s,"swordsmen").length,1);
 const end=s.snapshot(0).players[0].stock;
 assert.equal(end.sword,start.sword-1);assert.equal(end.plateArmor,start.plateArmor-1);
});

test("dairy livestock is physically delivered, tanned and consumed by a crossbow recruit",()=>{
 let s=fresh();
 build(s,"dairy-farm");build(s,"tanner");
 const cp=s.checkpoint(),barracks=own(s,"barracks")[0];
 for(const store of cp.sides[0].economy.logistics.storages){delete store.inventory.cows;delete store.inventory.leatherArmor;}
 s=restoreGameSession(cp,0);
 const order={type:"recruit",building:barracks.id,unit:"crossbowmen"};
 assert.throws(()=>s.command(0,order),/Brakuje/);
 for(let i=1;i<=2200;i++){
  s.advance(i*100,["a","b"]);
  if(i%10===0&&s.snapshot(0).players[0].stock.leatherArmor>0)break;
 }
 const start=s.snapshot(0).players[0].stock;
 assert.ok(start.leatherArmor>0);
 s.command(0,order);
 const end=s.snapshot(0).players[0].stock;
 assert.equal(own(s,"crossbowmen").length,1);assert.equal(end.leatherArmor,start.leatherArmor-1);
});

test("freshly extracted pitch fuels a pit, projectile ignition and a staffed fire response",()=>{
 let s=fresh();
 build(s,"pitch-worker");
 const archer=own(s,"archers")[0];
 build(s,"braizer",p=>Math.hypot(p.x-archer.x,p.y-archer.y)<72);
 const cp=s.checkpoint();
 for(const store of cp.sides[0].economy.logistics.storages)delete store.inventory.pitch;
 s=restoreGameSession(cp,0);
 let tick=1;
 while(tick<1000&&s.snapshot(0).players[0].stock.pitch===0){s.advance(tick*100,["a","b"]);tick++;}
 const start=s.snapshot(0).players[0].stock.pitch;
 assert.ok(start>0);
 const pit=build(s,"tar-pit",p=>Math.hypot(p.x-archer.x,p.y-archer.y)<165).entity;
 assert.equal(s.snapshot(0).players[0].stock.pitch,start-1);
 const well=build(s,"well",p=>Math.hypot(p.x-pit.x,p.y-pit.y)<120).entity;
 for(let i=0;i<60;i++)s.advance(tick++*100,["a","b"]);
 s.command(0,{type:"special",building:pit.id});
 assert.equal(s.snapshot(0).fires.length,0);
 let ignited=false,responded=false;
 for(let i=0;i<150;i++){
  s.advance(tick++*100,["a","b"]);
  const view=s.snapshot(0);
  ignited||=view.fires.length>0;
  responded||=view.players[0].economy.worksites.find(w=>w.id===well.id)?.waiting==="Interwencja";
  if(ignited&&responded&&!view.fires.length)break;
 }
 assert.equal(ignited,true);assert.equal(responded,true);assert.equal(s.snapshot(0).fires.length,0);
});

test("new tall watchtower uses real platform height, exact movement and checkpoint restoration",async()=>{
 const {buildingPlatform}=await import("../src/engine/building-platforms.ts");
 let s=fresh();
 const {entity}=build(s,"watchtower");
 const keep=own(s,"keep")[0],cp=s.checkpoint(),b=cp.entities.find(e=>e.id===entity.id),p=buildingPlatform(b),u=cp.entities.find(e=>e.side===0&&e.type==="archers");
 assert.ok(p.height>75);
 const grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]={...tile};
 assert.ok(worldToCell(grid,p.approach)?.walkable);
 // Place the test soldier just outside the door; all movement is through actual shared commands.
 u.x=p.approach.x;u.y=p.approach.y;s=restoreGameSession(cp,0);
 const goal={x:p.cells[0].x+1,y:p.cells[0].y+1};
 s.command(0,{type:"garrison",ids:[u.id],building:b.id,point:goal});
 for(let i=1;i<=20;i++)s.advance(i*100,["a","b"]);
 const moved=s.checkpoint().entities.find(e=>e.id===u.id);
 assert.equal(moved.platformId,p.id);assert.equal(moved.heightZ,p.height);assert.equal(moved.x,goal.x);assert.equal(moved.y,goal.y);
 const restored=restoreGameSession(s.checkpoint(),2000);assert.deepEqual(restored.snapshot(0),s.snapshot(0));
 const next={x:goal.x+2,y:goal.y+2};restored.command(0,{type:"garrison",ids:[u.id],building:b.id,point:next});
 for(let i=21;i<=30;i++)restored.advance(i*100,["a","b"]);
 const final=restored.checkpoint().entities.find(e=>e.id===u.id);assert.equal(final.x,next.x);assert.equal(final.y,next.y);
});

test("an atomic double perimeter can exceed the old seventy-object cap and reserves distinct wall budget",()=>{
 const cp=structuredClone(base);
 cp.scenario={...cp.scenario,limits:{walls:100},territory:{mode:"free"}};
 const grid=createScenarioGrid(cp.scenario);
 const first=worldPositionForCell(grid,120,95),last=worldPositionForCell(grid,133,107);
 for(let row=95;row<=107;row++)for(let col=120;col<=150;col++){
  const index=row*grid.columns+col;
  cp.changes.push([index,{...grid.tiles[index],terrain:"sand",elevation:0,walkable:true,buildable:true,naturalWalkable:true,naturalBuildable:true}]);
 }
 const s=restoreGameSession(cp);
 s.command(0,{type:"build-line",building:"wall-low",start:first,end:last,atomic:true,pattern:"double-perimeter"});
 assert.equal(own(s,"wall-low").length,92);
 build(s,"hovel");
 const prior=JSON.parse(JSON.stringify(s.checkpoint()));
 const start=worldPositionForCell(grid,140,95),end=worldPositionForCell(grid,149,95);
 assert.throws(()=>s.command(0,{type:"build-line",building:"wall-low",start,end,atomic:true}),/Limit kategorii/);
 assert.deepEqual(JSON.parse(JSON.stringify(s.checkpoint())),prior);
 const restored=restoreGameSession(prior);
 assert.equal(own(restored,"wall-low").length,92);
 restored.command(0,{type:"undo-build"});
 restored.command(0,{type:"undo-build"});
 assert.equal(own(restored,"wall-low").length,0);
 assert.equal(restored.snapshot(0).players[0].stock.stone,cp.sides[0].stock.stone);
});

test("l-shaped scenario territory rejects construction in its cutout",()=>{
 const cp=structuredClone(base);
 cp.scenario={...cp.scenario,territory:{mode:"scenario",regions:[{side:0,polygon:[
  {col:12,row:10},{col:38,row:10},{col:38,row:16},{col:20,row:16},{col:20,row:28},{col:12,row:28}
 ]}]}};
 const grid=createScenarioGrid(cp.scenario),s=restoreGameSession(cp);
 s.command(0,{type:"build",building:"wall-low",...worldPositionForCell(grid,14,19)});
 assert.throws(()=>s.command(0,{type:"build",building:"wall-low",...worldPositionForCell(grid,30,19)}),/poza obszarem/);
});
