import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createLobbyStore} from "../bin/lobby.mjs";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"},{id:"c",nick:"C",controller:"ai"},{id:"d",nick:"D",controller:"ai"}];
test("four factions have independent property and elimination is not premature victory",()=>{
 const s=createGameSession(players,0);const v=s.snapshot(2);
 assert.equal(v.players.length,4);assert.equal(v.entities.filter(e=>e.type==="lord").length,4);
 const u=v.entities.find(e=>e.side===2&&e.kind==="unit");assert.throws(()=>s.command(1,{type:"stop",ids:[u.id]}),{status:403});
 s.command(0,{type:"surrender"});assert.equal(s.phase,"playing");assert.equal(s.snapshot(2).players[0].eliminated,true);assert.ok(!s.snapshot(2).entities.some(e=>e.side===0));
 const restored=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);assert.deepEqual(restored.snapshot(2),s.snapshot(2));
 restored.command(1,{type:"surrender"});assert.equal(restored.phase,"playing");restored.command(3,{type:"surrender"});assert.equal(restored.snapshot(2).winner,2);
});
test("lobby selects scenario and adds AI to two human participants",()=>{
 const l=createLobbyStore({now:()=>0});const a=l.handle("create",{nick:"Host",name:"Test",scenario:{id:"frontier-balanced",size:200},aiCount:2}),b=l.handle("join",{nick:"Guest",code:a.room.code});
 const body=p=>({code:a.room.code,token:p.token});l.handle("ready",{...body(a),ready:true});l.handle("ready",{...body(b),ready:true});l.handle("start",body(a));
 const v=l.handle("match",body(a)).match;assert.equal(v.players.length,4);assert.equal(v.players.filter(p=>p.controller==="ai").length,2);
 assert.throws(()=>l.handle("create",{nick:"Host",name:"Bad",scenario:{id:"imported-map-one",size:400},aiCount:0}),{status:400});
});
