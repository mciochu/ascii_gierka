import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import WebSocket from "ws";
import {attachGameSocket} from "../bin/game-socket.mjs";
import {createLobbyStore} from "../bin/lobby.mjs";
import {applySnapshotDelta,createSnapshotDelta} from "../src/networking/snapshot-delta.ts";
function setup(){let now=100;const store=createLobbyStore({now:()=>now});const a=store.handle("create",{nick:"Host",name:"Duel"}),b=store.handle("join",{nick:"Guest",code:a.room.code});const body=p=>({code:a.room.code,token:p.token});store.handle("ready",{...body(a),ready:true});store.handle("ready",{...body(b),ready:true});store.handle("start",body(a));return {store,a,b,body,advance:()=>{now+=100;store.advanceAll();}};}
test("sequenced commands are idempotent and reject a gap",()=>{const {store,a,body}=setup(),auth=body(a);const before=store.handle("socket-auth",auth);const barracks=before.match.entities.find(e=>e.side===0&&e.type==="barracks"),cmd={...auth,sequence:1,command:{type:"recruit",building:barracks.id,unit:"archers"}};const first=store.handle("socket-command",cmd),repeat=store.handle("socket-command",cmd);assert.equal(first.ack.ok,true);assert.deepEqual(first,repeat);assert.equal(first.match.players[0].stock.gold,before.match.players[0].stock.gold-12);assert.throws(()=>store.handle("socket-command",{...cmd,sequence:3}),{status:409});});
test("HTTP retries and socket reconnect share one authoritative sequence per faction",()=>{
 const {store,a,b,body,advance}=setup(),host=store.handle("match",body(a)),guest=store.handle("match",body(b));
 const recruit=(p,view,side)=>({...body(p),sequence:1,command:{type:"recruit",unit:"archers",quantity:2,
  building:view.match.entities.find(e=>e.side===side&&e.type==="barracks").id}});
 const aOrder=recruit(a,host,0),bOrder=recruit(b,guest,1);
 assert.throws(()=>store.handle("command",{...aOrder,sequence:undefined}),{status:400});
 assert.equal(store.handle("command",aOrder).ack.ok,true);
 assert.equal(store.handle("socket-command",bOrder).ack.ok,true);
 advance();
 assert.equal(store.handle("socket-command",aOrder).ack.ok,true);
 assert.equal(store.handle("command",bOrder).ack.ok,true);
 for(const [p,initial,side] of [[a,host,0],[b,guest,1]]){
  const state=store.handle("match",body(p));
  assert.equal(state.lastSequence,1);
  assert.equal(state.match.players[side].stock.gold,initial.match.players[side].stock.gold-24);
  assert.equal(state.match.players[side].stock.bow,initial.match.players[side].stock.bow-2);
  assert.equal(state.match.players[1-side].stock.bow,0);
  assert.equal(state.match.entities.filter(e=>e.side===side&&e.type==="archers").length,
   initial.match.entities.filter(e=>e.side===side&&e.type==="archers").length+2);
 }
});
test("delta round trip preserves complete snapshot including removals and order",()=>{const {store,a,body,advance}=setup(),auth=body(a),before=store.handle("socket-auth",auth).match;advance();const after=store.handle("socket-auth",auth).match;assert.deepEqual(applySnapshotDelta(before,createSnapshotDelta(before,after)),after);});
test("real WebSocket authenticates two clients, pushes ticks and acknowledges a command after reconnect",async()=>{
 const {store,a,b,body,advance}=setup(),server=createServer(),transport=attachGameSocket(server,store);server.listen(0,"127.0.0.1");await once(server,"listening");
 const root="127.0.0.1:"+server.address().port,clients=[];
 function connect(p){const ws=new WebSocket("ws://"+root+"/dominium/api/game",{origin:"http://"+root});clients.push(ws);const messages=[];ws.on("message",raw=>messages.push(JSON.parse(raw.toString())));return {ws,messages,auth:()=>ws.send(JSON.stringify({kind:"auth",...body(p)}))};}
 async function until(fn){for(let i=0;i<150;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,10));}throw Error("timeout");}
 try{
  const c=connect(a),d=connect(b);await Promise.all([once(c.ws,"open"),once(d.ws,"open")]);c.auth();d.auth();
  const welcome=await until(()=>c.messages.find(m=>m.kind==="welcome"));const opposing=await until(()=>d.messages.find(m=>m.kind==="welcome"));
  assert.ok(welcome.match.players[0].economy);
  assert.equal(opposing.match.players[0].economy,undefined);
  assert.equal(opposing.match.players[0].stock.gold,0);
  assert.equal(welcome.chat,true);
  c.ws.send(JSON.stringify({kind:"chat",text:"   Przygotuj patrol   ",author:"Guest"}));
  const received=await until(()=>d.messages.find(m=>m.kind==="chat"));
  assert.deepEqual(received,{kind:"chat",text:"Przygotuj patrol",author:"Host"});
  c.ws.send(JSON.stringify({kind:"chat",text:"Drugie zdanie"}));
  assert.equal((await until(()=>c.messages.find(m=>m.kind==="error"&&m.status===429))).status,429);
  const barracks=welcome.match.entities.find(e=>e.side===0&&e.type==="barracks"),command={kind:"command",sequence:1,command:{type:"recruit",building:barracks.id,unit:"archers"}};
  c.ws.send(JSON.stringify(command));assert.ok((await until(()=>c.messages.find(m=>m.kind==="ack")))?.ok);
  advance();await until(()=>d.messages.some(m=>m.kind==="delta"&&m.delta.meta.tick===1));
  c.ws.close();await once(c.ws,"close");const r=connect(a);await once(r.ws,"open");r.auth();const again=await until(()=>r.messages.find(m=>m.kind==="welcome"));assert.equal(again.lastSequence,1);
  assert.equal(again.match.players[0].stock.gold,welcome.match.players[0].stock.gold-12);
  r.ws.send(JSON.stringify(command));assert.ok((await until(()=>r.messages.find(m=>m.kind==="ack")))?.ok);assert.equal(store.handle("socket-auth",body(a)).match.players[0].stock.gold,welcome.match.players[0].stock.gold-12);
 }finally{for(const ws of clients)ws.terminate();transport.close();server.close();await once(server,"close");}
});
