import test from "node:test";
import assert from "node:assert/strict";
import {createScenarioGrid,STARTS} from "../src/maps/session-scenarios.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {findGridPath,worldToCell} from "../src/engine/grid.ts";
test("balanced scenario has equal resource cells for both sides on 200, 400 and 800 square maps",()=>{
 for(const size of [200,400,800]){
  const grid=createScenarioGrid({id:"frontier-balanced",size});
  assert.equal(grid.columns,size);assert.equal(grid.rows,size);
  const counts=STARTS.map(s=>{
   const counts={};const col=Math.floor(s.x/grid.tileWidth),row=Math.floor(s.y/grid.tileHeight);
   for(let dy=-26;dy<=26;dy++)for(let dx=-26;dx<=26;dx++){
    const t=grid.tiles[(row+dy)*size+col+dx*s.dir];counts[t.terrain]=(counts[t.terrain]??0)+1;
   }return counts;
  });
  assert.deepEqual(counts[0],counts[1]);
  for(const resource of ["forest","oasis","stone","iron","tar"])assert.ok(counts[0][resource]>0,resource);
 }
});
test("AI acts through ordinary recruitment and construction commands with real economy",()=>{
 const players=[{id:"a",nick:"A"},{id:"b",nick:"Bot",controller:"ai"}];
 const session=createGameSession(players,0);const initial=session.snapshot(1),humanBefore=session.snapshot(0);
 for(let i=1;i<=60;i++)session.advance(i*100,["a"]);
 const next=session.snapshot(1);
 assert.equal(next.paused,false);
 assert.ok(next.entities.filter(e=>e.side===1).length>initial.entities.filter(e=>e.side===1).length);
 assert.ok(next.players[1].stock.gold<=initial.players[1].stock.gold);
 assert.deepEqual(session.snapshot(0).players[0].stock,humanBefore.players[0].stock);
});

test("AI builds a connected defensive approach with real stone when a threat enters its estate",()=>{
 const players=[{id:"bot",nick:"Bot",controller:"ai"},{id:"human",nick:"Human"}];
 const cp=createGameSession(players,0).checkpoint();
 const keep=cp.entities.find(e=>e.side===0&&e.type==="keep");
 const threat=cp.entities.find(e=>e.side===1&&e.type==="spearmen");
 Object.assign(threat,{x:keep.x+320,y:keep.y,stance:"stand-ground",health:10000,maxHealth:10000,attackDamage:0});
 const s=restoreGameSession(cp,0),initialStone=s.snapshot(0).players[0].stock.stone;
 for(let i=1;i<=560;i++)s.advance(i*100,["human"]);
 const view=s.snapshot(0),owned=view.entities.filter(e=>e.side===0);
 const gate=owned.find(e=>["gate-small","gate-large"].includes(e.type));
 const walls=owned.filter(e=>["wall-low","wall-high"].includes(e.type));
 assert.ok(gate);
 assert.ok(walls.some(e=>Math.hypot(e.x-gate.x,e.y-gate.y)===25));
 assert.ok(view.players[0].stock.stone<initialStone);
 assert.ok(view.entities.some(e=>e.id===threat.id));
 assert.equal(s.phase,"playing");
});
