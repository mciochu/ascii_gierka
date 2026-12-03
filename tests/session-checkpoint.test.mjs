import {expandAtEdge} from "./helpers/storage-expansion.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {initializeMapOne} from "../src/maps/map-01.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"Bot",controller:"ai"}];
test("checkpoint resumes exact deterministic world including commands, economy and AI",()=>{
 const s=createGameSession(players,0);const unit=s.snapshot(0).entities.find(e=>e.side===0&&e.type==="spearmen");
 s.command(0,{type:"move",ids:[unit.id],x:unit.x+100,y:unit.y+75});
 s.command(0,{type:"set-tax",tax:"low"});
 for(let i=1;i<=123;i++)s.advance(i*100,["a"]);
 const checkpoint=JSON.parse(JSON.stringify(s.checkpoint()));
 const restored=restoreGameSession(checkpoint,0);
 assert.deepEqual(restored.snapshot(0),s.snapshot(0));
 for(let i=1;i<=80;i++){s.advance(12300+i*100,["a"]);restored.advance(i*100,["a"]);assert.deepEqual(restored.snapshot(0),s.snapshot(0));}
 const invalid=structuredClone(checkpoint);invalid.sides[0].economy.gold=-1;
 assert.throws(()=>restoreGameSession(invalid,0));
});
test("imported map uses the shared session with real starting castles",async()=>{
 await initializeMapOne();
 const s=createGameSession(players,0,{scenario:{id:"imported-map-one",size:200}}),view=s.snapshot(0);
 assert.equal(view.scenario.id,"imported-map-one");assert.equal(view.entities.filter(e=>e.type==="keep").length,2);
 for(let i=1;i<=20;i++)s.advance(i*100,["a"]);
 assert.equal(s.snapshot(0).tick,20);
});

test("solo sandbox builds through shared commands and restores without creating an opponent", () => {
 const scenario = {id:"frontier-balanced",size:200,participants:1};
 const session = createGameSession([{id:"local",nick:"Ty"}],0,{scenario});
 const start = session.snapshot(0);
 assert.equal(start.players.length,1);
 assert.equal(start.entities.filter(e=>e.type==="lord").length,1);
 const storage = start.entities.find(e=>e.type==="stockpile");
 expandAtEdge(session,storage);
 session.command(0,{type:"set-tax",tax:"low"});
 for(let i=1;i<=100;i++)session.advance(i*100,["local"]);
 const checkpoint = session.checkpoint();
 const resumed = createGameSession(checkpoint.sides,0,{scenario,checkpoint});
 assert.equal(resumed.snapshot(0).phase,"playing");
 assert.ok(resumed.snapshot(0).entities.some(e=>e.storageParentId===storage.id));
 assert.equal(resumed.snapshot(0).players[0].economy.tax,"low");
 assert.deepEqual(resumed.checkpoint(),checkpoint);
});
