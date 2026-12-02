import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {SIEGE_MACHINES} from "../src/engine/siege.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
test("every siege machine requires an engineer, consumes exact resources and completes in shared ticks",()=>{
 for(const [machine,spec] of Object.entries(SIEGE_MACHINES)){
  const s=createGameSession(players,0);const keep=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="keep");let guild;
  for(let dy=-300;dy<=300&&!guild;dy+=50)for(let dx=-300;dx<=300&&!guild;dx+=50){try{s.command(0,{type:"build",building:"engineer-guild",x:keep.x+dx,y:keep.y+dy});guild=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="engineer-guild");}catch{}}
  assert.ok(guild);s.command(0,{type:"recruit",building:guild.id,unit:"engineers"});
  const engineer=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="engineers");
  if(spec.crew>1){
   const incomplete=s.checkpoint();
   assert.throws(()=>s.command(0,{type:"construct-siege",engineer:engineer.id,machine}),/inżynierów/);
   assert.deepEqual(s.checkpoint(),incomplete);
   s.command(0,{type:"recruit",building:guild.id,unit:"engineers",quantity:spec.crew-1});
  }
  const before=s.snapshot(0);
  assert.throws(()=>s.command(1,{type:"construct-siege",engineer:engineer.id,machine}),{status:403});
  s.command(0,{type:"construct-siege",engineer:engineer.id,machine});const started=s.snapshot(0),job=started.entities.find(e=>e.type===machine);
  assert.ok(job);assert.equal(job.siegeBuildRemaining,spec.seconds);assert.equal(started.players[0].stock.wood,before.players[0].stock.wood-spec.wood);assert.equal(started.players[0].stock.gold,before.players[0].stock.gold-spec.gold);
  const crew=started.entities.filter(e=>e.siegeJobId===job.id);
  assert.equal(crew.length,spec.crew);
  assert.throws(()=>s.command(0,{type:"move",ids:[job.id],x:job.x+50,y:job.y}));
  const cancelled=restoreGameSession(s.checkpoint(),0);
  cancelled.command(0,{type:"stop",ids:[engineer.id]});
  assert.ok(!cancelled.snapshot(0).entities.some(e=>e.id===job.id||e.siegeJobId===job.id));
  assert.ok(crew.every(builder=>cancelled.snapshot(0).entities.some(e=>e.id===builder.id)));
  assert.deepEqual(cancelled.snapshot(0).players[0].stock,started.players[0].stock);
  const r=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);for(let t=1;t<=Math.ceil(spec.seconds*10)+2;t++)r.advance(t*100,["a","b"]);
  const done=r.snapshot(0);assert.equal(done.entities.find(e=>e.id===job.id).siegeBuildRemaining,0);assert.ok(crew.every(builder=>!done.entities.some(e=>e.id===builder.id)));
 }
});
