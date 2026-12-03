import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createAIControllers} from "../src/maps/session-scenarios.ts";
import {advanceBattle,fairUnitOrder} from "../src/engine/battle.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {createWorldGrid} from "../src/engine/grid.ts";
import {formationDestinations} from "../src/engine/movement.ts";

test("strategic AI persists profile and work, stays private, and restores legacy saves",()=>{
 const players=[{id:"human"},{id:"ai",controller:"ai",ai:{profile:"balanced-v1",difficulty:"expert"}}];
 const options={aiDiagnostics:true},game=createGameSession(players,0,options);
 for(let i=1;i<=300;i++)game.advance(i*100,["human"]);
 const ai=game.inspectAI(1),save=JSON.parse(JSON.stringify(game.checkpoint()));
 assert.equal(ai.difficulty,"expert");
 assert.ok(ai.diagnostics.accepted>0);
 assert.ok(ai.tasks.some(t=>t.status==="done"||t.status==="blocked"));
 assert.equal(game.snapshot(0).players[1].ai,undefined);
 assert.ok(save.sides[1].ai.sequence>0);
 const restored=restoreGameSession(save,30000,options);
 for(let i=301;i<=700;i++){game.advance(i*100,["human"]);restored.advance(i*100,["human"]);}
 assert.deepEqual(JSON.parse(JSON.stringify(restored.checkpoint())),JSON.parse(JSON.stringify(game.checkpoint())));
 delete save.sides[1].ai;
 const legacy=restoreGameSession(save,30000);
 assert.equal(legacy.inspectAI(1).profile,"balanced-v1");
 assert.equal(legacy.inspectAI(1).difficulty,"normal");
});

test("observers reuse the real session economy with distinct scenario assets",()=>{
 for(const id of ["ai-economy","ai-castle"]){
  const scenario={id,size:200},players=createAIControllers(1);
  assert.throws(()=>createGameSession([{id:"human"}],0,{scenario}));
  const game=createGameSession(players,0,{scenario});
  const first=game.snapshot(0);
  for(let i=1;i<=600;i++)game.advance(i*100,[]);
  const latest=game.snapshot(0);
  assert.ok(latest.entities.filter(e=>e.kind==="building").length>first.entities.filter(e=>e.kind==="building").length);
  if(id==="ai-castle")assert.ok(latest.entities.some(e=>["gate-small","gate-large"].includes(e.type))&&latest.entities.some(e=>e.type==="wall-high"));
  else assert.equal(latest.entities.filter(e=>e.kind==="unit").length,1);
 }
});

test("simultaneous melee is independent of faction insertion and unit IDs",()=>{
 const grid=createWorldGrid(32);
 grid.tiles.forEach(t=>{t.walkable=true;});
 for(const reverse of [false,true]){
  const common={kind:"unit",unitClass:"spearmen",health:10,maxHealth:10,attackDamage:20,attackRange:100,attackCooldown:0,y:150};
  const a={...common,id:"e9",team:"player",x:150,attackTargetId:"e1000"};
  const b={...common,id:"e1000",team:"enemy",x:175,attackTargetId:"e9"};
  const entities=reverse?[b,a]:[a,b];
  const defeated=advanceBattle({grid,entities,fireSystem:createFireSystemState(),projectiles:[],tick:1,hooks:{fearMultiplier:()=>1,launch:()=>{}}},.1);
  assert.equal(defeated.length,2);
  assert.ok(a.health<=0&&b.health<=0);
 }
 const groups=Array.from({length:400},(_,i)=>[{team:"player",id:"a"+i},{team:"enemy",id:"b"+i}]).flat();
 for(let tick=0;tick<800;tick++)assert.equal(fairUnitOrder(groups,tick).slice(0,8).filter(u=>u.team==="player").length,4);
});

test("four formation shapes have unique positions and place ranged units behind melee",()=>{
 const grid=createWorldGrid(200);
 grid.tiles.forEach(t=>{t.walkable=true;});
 const units=Array.from({length:400},(_,i)=>({id:String(i),x:400+i%20*25,y:400+Math.floor(i/20)*25,role:i<200?0:1}));
 for(const shape of ["square","line","column","dispersed"]){
  const result=formationDestinations(grid,units,{x:2200,y:1800},{shape,face:{x:3300,y:1800}},u=>u.role);
  assert.equal(result.length,400);
  assert.equal(new Set(result.map(({point})=>point.x+":"+point.y)).size,400);
  assert.ok(Math.min(...result.filter(r=>r.unit.role===0).map(r=>r.point.x))>=Math.max(...result.filter(r=>r.unit.role===1).map(r=>r.point.x)));
 }
});
