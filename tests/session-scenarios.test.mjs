import test from "node:test";
import assert from "node:assert/strict";
import {createScenarioGrid,STARTS} from "../src/maps/session-scenarios.ts";
import {createGameSession} from "../src/engine/game-session.mjs";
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
