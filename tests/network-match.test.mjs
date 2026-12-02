import test from "node:test";
import assert from "node:assert/strict";
import {createMatch} from "../bin/match.mjs";
import {createLobbyStore} from "../bin/lobby.mjs";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
function publicEntities(view){return view.entities.map(({output,progress,workers,waiting,specialStock,siegeJobId,...entity})=>entity);}
function fixture(){const m=createMatch(players,0);let t=0;return {m,advance:(seconds,ids=["a","b"])=>{for(let i=0;i<seconds*10;i++){t+=100;m.advance(t,ids);}}};}
test("network match initializes balanced separate armies, shared state and territory",()=>{
 const {m}=fixture(),a=m.snapshot(0),b=m.snapshot(1);
 assert.equal(a.self,0);assert.equal(b.self,1);assert.deepEqual(publicEntities(a),publicEntities(b));
 assert.deepEqual(a.players[0].stock,b.players[1].stock);
 assert.ok(a.players[0].stock.gold>0);
 for(const [view,opponent] of [[a,1],[b,0]]){
  assert.equal(view.players[opponent].economy,undefined);
  assert.ok(Object.values(view.players[opponent].stock).every(n=>n===0));
  assert.equal(view.players[opponent].population,0);
  assert.equal(view.players[opponent].employed,0);
  assert.equal(view.entities.find(e=>e.side===opponent&&e.type==="woodcutter").output,undefined);
 }
 for(const side of [0,1]){assert.equal(a.entities.filter(e=>e.side===side&&e.type==="lord").length,1);assert.equal(a.entities.filter(e=>e.side===side&&e.kind==="unit").length,10);}
});
test("server rejects foreign units and structures; movement and recruitment appear in both snapshots",()=>{
 const {m,advance}=fixture(),a=m.snapshot(0);
 const unit=a.entities.find(e=>e.side===0&&e.type==="spearmen"),enemy=a.entities.find(e=>e.side===1&&e.type==="spearmen"),barracks=a.entities.find(e=>e.side===0&&e.type==="barracks"),enemyBarracks=a.entities.find(e=>e.side===1&&e.type==="barracks");
 assert.throws(()=>m.command(0,{type:"move",ids:[enemy.id],x:1000,y:1000}),{status:403});
 assert.throws(()=>m.command(0,{type:"recruit",building:enemyBarracks.id,unit:"archers"}),{status:403});
 assert.throws(()=>m.command(0,{type:"move",ids:[unit.id],x:-100,y:1000}));
 m.command(0,{type:"move",ids:[unit.id],x:unit.x+200,y:unit.y+100});advance(3);
 const moved=m.snapshot(1).entities.find(e=>e.id===unit.id);assert.ok(Math.hypot(moved.x-unit.x,moved.y-unit.y)>20);
 const before=m.snapshot(0),beforeOpponent=m.snapshot(1);m.command(0,{type:"recruit",building:barracks.id,unit:"archers"});const after=m.snapshot(0),opponent=m.snapshot(1);
 assert.equal(after.entities.length,before.entities.length+1);assert.equal(after.players[0].stock.gold,before.players[0].stock.gold-12);
 assert.equal(after.players[0].stock.bow,before.players[0].stock.bow-1);
 assert.deepEqual(publicEntities(after),publicEntities(opponent));
 assert.deepEqual(opponent.players[1].stock,beforeOpponent.players[1].stock);
 assert.deepEqual(opponent.players[0].stock,beforeOpponent.players[0].stock);
});
test("build validates territory, blocks duplicate footprints, consumes only own resources",()=>{
 const {m}=fixture(),a=m.snapshot(0),keep=a.entities.find(e=>e.type==="keep"&&e.side===0),enemyKeep=a.entities.find(e=>e.type==="keep"&&e.side===1);
 assert.throws(()=>m.command(0,{type:"build",building:"hovel",x:enemyKeep.x,y:enemyKeep.y}));
 const opponentBefore=m.snapshot(1);
 let placed;
 for(let y=-300;y<=300&&!placed;y+=50)for(let x=-300;x<=300&&!placed;x+=50)try{m.command(0,{type:"build",building:"hovel",x:keep.x+x,y:keep.y+y});placed={x:keep.x+x,y:keep.y+y};}catch{}
 assert.ok(placed);assert.throws(()=>m.command(0,{type:"build",building:"hovel",...placed}));
 const b=m.snapshot(0),opponent=m.snapshot(1);assert.equal(b.players[0].stock.wood,a.players[0].stock.wood-6);assert.deepEqual(opponent.players[1].stock,opponentBefore.players[1].stock);
 assert.equal(b.players[0].housing,a.players[0].housing+8);assert.equal(opponent.entities.length,a.entities.length+1);
 assert.equal(opponent.players[0].housing,opponentBefore.players[0].housing);
});
test("real-time pause on connection loss, surrender and no commands after outcome",()=>{
 const {m,advance}=fixture();advance(2);const t=m.snapshot(0).tick;advance(2,["a"]);assert.equal(m.snapshot(0).tick,t);assert.equal(m.snapshot(0).paused,true);
 advance(1);assert.ok(m.snapshot(1).tick>t);m.command(1,{type:"surrender"});assert.equal(m.snapshot(0).winner,0);
 assert.throws(()=>m.command(0,{type:"surrender"}),{status:409});
});
test("lobby starts only with two ready players and authenticated host; guests share the match",()=>{
 let now=100;const store=createLobbyStore({now:()=>now});
 const a=store.handle("create",{nick:"Host",name:"Duel"}),b=store.handle("join",{nick:"Guest",code:a.room.code});
 const body=(p,extra={})=>({code:a.room.code,token:p.token,...extra});
 assert.throws(()=>store.handle("start",body(a)),{status:409});
 store.handle("ready",body(a,{ready:true}));store.handle("ready",body(b,{ready:true}));
 assert.throws(()=>store.handle("start",body(b)),{status:403});assert.equal(store.handle("start",body(a)).room.phase,"playing");
 assert.deepEqual(store.handle("list",{}).rooms,[]);assert.throws(()=>store.handle("join",{nick:"Other",code:a.room.code}),{status:409});
 const host=store.handle("match",body(a)).match,guest=store.handle("match",body(b)).match;assert.deepEqual(publicEntities(host),publicEntities(guest));assert.equal(guest.self,1);
 assert.throws(()=>store.handle("match",{code:a.room.code,token:"bad"}),{status:401});
 now+=100;store.handle("leave",body(b));assert.equal(store.handle("match",body(a)).match.winner,0);
});

test("battle commands cause server-side damage and can end a match by killing a lord",()=>{
 const {m,advance}=fixture(),a=m.snapshot(0),lord=a.entities.find(e=>e.side===1&&e.type==="lord");
 const attackers=a.entities.filter(e=>e.side===0&&e.type==="archers").map(e=>e.id);
 assert.throws(()=>m.command(0,{type:"attack",ids:attackers,target:a.entities.find(e=>e.side===0&&e.type==="lord").id}));
 m.command(0,{type:"attack",ids:attackers,target:lord.id});
 // Advance both players' simulated clock, without browser timings.
 advance(50);
 const b=m.snapshot(1),remaining=b.entities.find(e=>e.id===lord.id);
 assert.equal(remaining,undefined,"the opposing lord is killed by actual combat");
 assert.equal(b.phase,"finished");assert.equal(b.winner,0);
});

test("lobby scheduler advances match without client polling and does not double-step",()=>{
 let now=100;const store=createLobbyStore({now:()=>now});
 const a=store.handle("create",{nick:"Host",name:"Duel"}),b=store.handle("join",{nick:"Guest",code:a.room.code});
 const body=(p,extra={})=>({code:a.room.code,token:p.token,...extra});
 store.handle("ready",body(a,{ready:true}));store.handle("ready",body(b,{ready:true}));store.handle("start",body(a));
 const initial=store.handle("match",body(a)).match.tick;
 for(let i=0;i<20;i++){now+=100;store.advanceAll();}
 const after=store.handle("match",body(a)).match.tick;
 assert.equal(after,initial+20);
 assert.equal(store.handle("match",body(b)).match.tick,after);
});
test("invalid participant cannot surrender or request a snapshot",()=>{
 const {m}=fixture();
 assert.throws(()=>m.command(9,{type:"surrender"}),{status:403});
 assert.throws(()=>m.snapshot(9),{status:403});
 assert.equal(m.snapshot(0).phase,"playing");
});
test("undetected assassins are not transmitted to opposing clients or targetable by guessed id",()=>{
 const {m}=fixture(),a=m.snapshot(0),keep=a.entities.find(e=>e.side===0&&e.type==="keep");
 let camp;
 for(let y=-300;y<=300&&!camp;y+=50)for(let x=-300;x<=300&&!camp;x+=50){
  try{m.command(0,{type:"build",building:"mercenary-camp",x:keep.x+x,y:keep.y+y});camp=m.snapshot(0).entities.find(e=>e.side===0&&e.type==="mercenary-camp");}catch(e){if(!e.status)throw e;}
 }
 assert.ok(camp);
 m.command(0,{type:"recruit",building:camp.id,unit:"assassins"});
 const assassin=m.snapshot(0).entities.find(e=>e.type==="assassins");
 assert.ok(assassin);
 const opponent=m.snapshot(1);
 assert.ok(!opponent.entities.some(e=>e.id===assassin.id));
 const enemy=opponent.entities.find(e=>e.side===1&&e.type==="spearmen");
 assert.throws(()=>m.command(1,{type:"attack",ids:[enemy.id],target:assassin.id}));
});
