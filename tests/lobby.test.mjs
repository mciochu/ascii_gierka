import test from "node:test";
import assert from "node:assert/strict";
import {createLobbyStore,createLobbyHandler} from "../bin/lobby.mjs";
import {createServer} from "node:http";
import {once} from "node:events";
function fixture(){let time=1000,i=0;const store=createLobbyStore({now:()=>time,codeGenerator:()=>"ABC234",tokenGenerator:()=>"token-"+(++i)});return {store,advance:n=>time+=n};}
test("create/join are shared across clients; credentials are not exposed; ready state and host migration",()=>{
 const {store}=fixture();
 const a=store.handle("create",{nick:"Władca",name:"Oblężenie"});
 assert.equal(a.room.players.length,1);assert.equal(a.room.selfId,a.room.hostId);
 const b=store.handle("join",{nick:"Rycerz",code:a.room.code.toLowerCase()});
 assert.equal(b.room.players.length,2);assert.notEqual(b.token,a.token);assert.notEqual(b.room.selfId,b.room.hostId);
 assert.ok(!JSON.stringify(b.room).includes(a.token));
 assert.equal(store.handle("ready",{code:b.room.code,token:b.token,ready:true}).room.players[1].ready,true);
 assert.equal(store.handle("state",{code:a.room.code,token:a.token}).room.players[1].ready,true);
 assert.throws(()=>store.handle("join",{nick:"Trzeci",code:a.room.code}),{status:409});
 assert.throws(()=>store.handle("ready",{code:a.room.code,token:"fake",ready:true}),{status:401});
 store.handle("leave",{code:a.room.code,token:a.token});
 const next=store.handle("state",{code:b.room.code,token:b.token});
 assert.equal(next.room.hostId,b.room.selfId);assert.equal(next.room.players.length,1);
 store.handle("leave",{code:b.room.code,token:b.token});
 assert.throws(()=>store.handle("state",{code:b.room.code,token:b.token}),{status:404});
});
test("validates nicknames, room names, missing codes and duplicate nicknames",()=>{
 const {store}=fixture();
 assert.throws(()=>store.handle("create",{nick:"x",name:"Room"}),{status:400});
 assert.throws(()=>store.handle("create",{nick:"Gracz",name:"x"}),{status:400});
 const a=store.handle("create",{nick:"Gracz",name:"Room"});
 assert.throws(()=>store.handle("join",{nick:"gracz",code:a.room.code}),{status:409});
 assert.throws(()=>store.handle("join",{nick:"Other",code:"BAD"}),{status:400});
 assert.throws(()=>store.handle("join",{nick:"Other",code:"ZZZ234"}),{status:404});
});
test("inactive rooms expire and polling preserves active members",()=>{
 const {store,advance}=fixture(),a=store.handle("create",{nick:"Gracz",name:"Room"}),b=store.handle("join",{nick:"Inny",code:a.room.code});
 advance(100_000);store.handle("state",{code:b.room.code,token:b.token});advance(21_000);
 const result=store.handle("state",{code:b.room.code,token:b.token});
 assert.equal(result.room.hostId,b.room.selfId);assert.equal(result.room.players.length,1);
 advance(121_000);assert.throws(()=>store.handle("state",{code:b.room.code,token:b.token}),{status:404});
});
test("HTTP lobby handler enforces JSON, POST, bounded body and serves actual lobby requests",async()=>{
 const handler=createLobbyHandler(fixture().store);
 const server=createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost").pathname)){res.writeHead(404);res.end();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");
 const root="http://127.0.0.1:"+server.address().port+"/api/lobby/";
 try{
  assert.equal((await fetch(root+"create")).status,405);
  assert.equal((await fetch(root+"create",{method:"POST",body:"x"})).status,415);
  const post=(action,body)=>fetch(root+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await post("create",{nick:"x".repeat(5000),name:"Room"})).status,413);
  const r=await post("create",{nick:"Host",name:"Room"});assert.equal(r.status,200);const a=await r.json();
  const join=await post("join",{nick:"Guest",code:a.room.code});assert.equal(join.status,200);
  assert.equal((await join.json()).room.players.length,2);
 }finally{server.closeAllConnections();server.close();await once(server,"close");}
});

test("public directory lists public rooms only, updates occupancy and removes empty rooms",()=>{
 const store=createLobbyStore({codeGenerator:(()=>{let n=0;return ()=>["ABC234","DEF567"][n++];})()});
 const a=store.handle("create",{nick:"Publiczny",name:"Otwarte",visibility:"public"});
 const b=store.handle("create",{nick:"Prywatny",name:"Ukryte",visibility:"private"});
 assert.equal(a.room.visibility,"public");assert.equal(b.room.visibility,"private");
 const listed=store.handle("list",{}).rooms;
 assert.deepEqual(listed,[{code:a.room.code,name:"Otwarte",host:"Publiczny",players:1,capacity:2}]);
 assert.ok(!JSON.stringify(listed).includes(b.room.code));assert.ok(!JSON.stringify(listed).includes(a.token));
 const guest=store.handle("join",{nick:"Gość",code:a.room.code});
 assert.equal(store.handle("list",{}).rooms[0].players,2);
 const privateGuest=store.handle("join",{nick:"Gość",code:b.room.code});
 assert.equal(privateGuest.room.visibility,"private");
 store.handle("leave",{code:a.room.code,token:a.token});
 assert.equal(store.handle("list",{}).rooms[0].host,"Gość");
 store.handle("leave",{code:a.room.code,token:guest.token});
 assert.deepEqual(store.handle("list",{}).rooms,[]);
 assert.throws(()=>store.handle("create",{nick:"Gracz",name:"Pokój",visibility:"unknown"}),{status:400});
});
test("expired public rooms vanish from directory",()=>{
 const {store,advance}=fixture();store.handle("create",{nick:"Gracz",name:"Pokój"});
 assert.equal(store.handle("list",{}).rooms.length,1);advance(121_000);assert.equal(store.handle("list",{}).rooms.length,0);
});
