import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createAIControllers} from "../src/maps/session-scenarios.ts";
import {advanceBattle,fairUnitOrder} from "../src/engine/battle.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {createWorldGrid,worldPositionForCell} from "../src/engine/grid.ts";
import {formationDestinations} from "../src/engine/movement.ts";
import {planMilitary} from "../src/engine/ai/military.mjs";
import {preservesRoutes} from "../src/engine/ai/construction.mjs";
import {profiles,difficulties} from "../src/engine/ai/profiles.mjs";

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

test("formation sizes place ranged units behind melee at unique positions",()=>{
 const grid=createWorldGrid(200);
 grid.tiles.forEach(t=>{t.walkable=true;});
 for(const size of [10,50,100,400,500])for(const shape of ["square","line","column","dispersed","defensive"]){
  const units=Array.from({length:size},(_,i)=>({id:String(i),x:400+i%20*25,y:400+Math.floor(i/20)*25,role:i<size/2?0:1}));
  const result=formationDestinations(grid,units,{x:2200,y:1800},{shape,face:{x:3300,y:1800}},u=>u.role);
  assert.equal(result.length,size);
  assert.equal(new Set(result.map(({point})=>point.x+":"+point.y)).size,size);
  assert.ok(Math.min(...result.filter(r=>r.unit.role===0).map(r=>r.point.x))>=Math.max(...result.filter(r=>r.unit.role===1).map(r=>r.point.x)));
 }
});

test("the castle sandbox completes a continuous perimeter and preserves usable gates",()=>{
 const game=createGameSession(createAIControllers(1),0,{scenario:{id:"ai-castle",size:200},aiDiagnostics:true});
 for(let i=1;i<=4500;i++)game.advance(i*100,[]);
 const save=game.checkpoint(),entities=save.entities,forts=entities.filter(e=>/^(wall-|gate-)/.test(e.type));
 const gate=forts.find(e=>e.type==="gate-large"),layout=save.sides[0].ai.castleLayout;
 assert.ok(gate&&layout);
 const col=gate.gridCol,row=gate.gridRow,cells=new Set(forts.map(f=>f.gridCol+":"+f.gridRow));
 for(let d=layout.rear;d<=0;d++)for(let y=layout.north;y<=layout.south;y++){
  if(d===layout.rear||d===0||y===layout.north||y===layout.south)assert.ok(cells.has((col+d)+":"+(row+y)),`gap at (${d}, ${y})`);
 }
 assert.ok(entities.some(e=>e.type==="stairs"));
 assert.ok(entities.some(e=>e.type==="drawbridge"||e.type==="bridge"));
 assert.ok(forts.some(e=>e.crenellated));
 assert.ok(forts.filter(e=>e.gateOpen).length>=2);
 assert.ok(game.inspectAI(0).diagnostics.timings.castle.calls>0);
});

test("an inherited understaffed settlement assigns idle workers and resumes food deliveries",()=>{
 const players=createAIControllers(1),scenario={id:"ai-economy",size:200};
 const first=createGameSession(players,0,{scenario});
 const cp=first.checkpoint(),s=cp.sides[0],farm=s.economy.worksites.find(w=>w.productionType==="apple-orchard");
 for(const v of s.economy.villagers.filter(v=>v.worksiteId===farm.id)){
  v.status="idle";v.worksiteId=undefined;v.targetX=undefined;v.targetY=undefined;v.moveTarget=undefined;v.movementQueue=[];
 }
 farm.workerIds=[];
 const game=restoreGameSession(cp);
 for(let i=1;i<=650;i++)game.advance(i*100,[]);
 const saved=game.checkpoint().sides[0].economy.worksites.find(w=>w.id===farm.id);
 assert.ok(saved.workerIds.length>0);
 assert.ok(saved.productionCycles>0);
});

test("profile settings configure worker reserve without changing starting economy or units",()=>{
 const participants=difficulty=>[{id:"lord",controller:"ai",ai:{difficulty,workerReserve:7}}];
 const easy=createGameSession(participants("easy"),0,{aiDiagnostics:true}),master=createGameSession(participants("master"),0,{aiDiagnostics:true});
 assert.deepEqual(master.snapshot(0),easy.snapshot(0));
 assert.equal(master.inspectAI(0).workerReserve,7);
 assert.equal(restoreGameSession(master.checkpoint()).inspectAI(0).workerReserve,7);
 assert.throws(()=>createGameSession([{id:"lord",controller:"ai",ai:{workerReserve:0}}]),RangeError);
 for(let i=1;i<=300;i++){easy.advance(i*100,[]);master.advance(i*100,[]);}
 assert.ok(master.inspectAI(0).diagnostics.passes.economy>easy.inspectAI(0).diagnostics.passes.economy);
});

test("the castle planner rejects a wall that cuts its only supply corridor",()=>{
 const grid=createWorldGrid(32),point=(x,y)=>worldPositionForCell(grid,x,y);
 for(const tile of grid.tiles)tile.walkable=tile.row===12;
 const keep={...point(10,12),id:"keep",type:"keep"},source=point(17,12);
 const world={grid,keep,buildings:[],byId:new Map(),side:{economy:{worksites:[{sourceX:source.x,sourceY:source.y}]}}};
 assert.equal(preservesRoutes(world,{type:"build",building:"wall-low",...point(14,12)}),false);
 assert.equal(preservesRoutes(world,{type:"build",building:"gate-small",...point(14,12)}),true);
 assert.equal(preservesRoutes(world,{type:"build",building:"wall-low",...point(14,13)}),true);
});

test("a wounded raiding army withdraws along a real route and keeps inaccessible troops out of the order",()=>{
 const profile=profiles["balanced-v1"],grid=createWorldGrid(32),point=(x,y)=>worldPositionForCell(grid,x,y);
 for(const tile of grid.tiles)tile.walkable=tile.col!==16;
 const keep={...point(4,16),id:"keep",type:"keep"},lord={...keep,id:"lord",type:"lord"};
 const enemy={...point(25,16),id:"enemy",type:"lord",side:1};
 const soldier=(id,x)=>({...point(x,16),id,side:0,team:"player",kind:"unit",type:"spearmen",unitClass:"spearmen",health:10,hp:10,maxHp:100,attackDamage:5});
 const a=soldier("a",10),b=soldier("b",19),foe={...soldier("foe",14),side:1,team:"enemy",hp:100,health:100,attackDamage:30};
 const state={goal:"attack",operations:{raid:{phase:"engage",target:enemy.id,ids:[a.id,b.id],initial:350,since:10}}};
 const commands=[];
 planMilitary({grid,tick:100,state,keep,lord,enemy,units:[a,b],buildings:[],own:[a,b],threat:{level:0,foes:[]},visible:u=>u.side===1,
  enemies:[],byId:new Map([a,b,enemy].map(u=>[u.id,u])),spatial:{unitsNear:()=>[foe]},settings:difficulties.normal,
  submit:c=>{commands.push(c);return true;}},profile);
 assert.equal(state.operations.raid.phase,"retreat");
 assert.equal(state.operations.raid.reason,"losses-exceed-local-support");
 assert.deepEqual(commands.find(c=>c.type==="move").ids,[a.id]);
});

test("AI constructs a paid siege machine with real engineers facing an enemy wall",()=>{
 const players=[{id:"bot",controller:"ai",ai:{workerReserve:1}},{id:"human"}];
 const game=createGameSession(players,0,{aiDiagnostics:true});
 function place(side,type){
  const before=game.snapshot(side),keep=before.entities.find(e=>e.side===side&&e.type==="keep");
  for(let dy=-375;dy<=375;dy+=25)for(let dx=-375;dx<=375;dx+=25){
   if(Math.hypot(dx,dy)<175)continue;
   try{game.command(side,{type:"build",building:type,x:keep.x+dx,y:keep.y+dy});}
   catch{continue;}
   return game.snapshot(side).entities.find(e=>e.side===side&&e.type===type&&!before.entities.some(old=>old.id===e.id));
  }
  assert.fail("Cannot place "+type);
 }
 const guild=place(0,"engineer-guild");
 place(1,"wall-high");place(1,"wall-high");
 game.command(0,{type:"recruit",building:guild.id,unit:"engineers",quantity:2});
 for(let i=1;i<=180;i++)game.advance(i*100,["human"]);
 const end=game.snapshot(0);
 assert.ok(end.entities.some(e=>e.side===0&&e.type==="catapult"&&!e.siegeBuildRemaining));
 assert.ok(game.inspectAI(0).diagnostics.recent.some(c=>c.type==="construct-siege"&&c.ok));
});

test("the guard intercepts an attack beside a lord far from the keep",async()=>{
 const {analyzeThreat}=await import("../src/engine/ai/analysis.mjs");
 const grid=createWorldGrid(100),point=(x,y)=>worldPositionForCell(grid,x,y);
 for(const tile of grid.tiles)tile.walkable=true;
 const keep={id:"keep",type:"keep",...point(10,20)},lord={id:"lord",type:"lord",side:0,...point(50,20)};
 const guard={id:"guard",type:"spearmen",unitClass:"spearmen",kind:"unit",health:80,attackDamage:8,side:0,...point(45,20)};
 const foe={...guard,id:"foe",side:1,attackTargetId:lord.id,...point(51,20)};
 const byId=new Map([keep,lord,guard,foe].map(e=>[e.id,e])),commands=[];
 const w={grid,keep,lord,side:{side:0},visible:u=>u.side===1,allUnits:[guard,foe,lord],byId,
  buildings:[keep],units:[guard],own:[keep,lord,guard],state:{goal:"defend",operations:{}},tick:3,
  spatial:{unitsNear:(p,r)=>[guard,foe,lord].filter(u=>Math.hypot(u.x-p.x,u.y-p.y)<=r)},
  submit:c=>{commands.push(c);return true;}};
 w.threat=analyzeThreat(w);
 assert.equal(w.threat.level,5);
 assert.deepEqual(w.threat.foes,[foe]);
 planMilitary(w,profiles["balanced-v1"]);
 const order=commands.find(c=>c.type==="attack-move"&&c.ids.includes(guard.id));
 assert.ok(order);
 assert.ok(Math.hypot(order.x-lord.x,order.y-lord.y)<=grid.tileWidth);
});
