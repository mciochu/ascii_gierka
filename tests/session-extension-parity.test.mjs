import {storageExpansionPoints} from "../src/engine/construction.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createLocalSession} from "../src/engine/local-session.mjs";
import {createMatch} from "../bin/match.mjs";
import {configureScenario,createAIControllers} from "../src/maps/session-scenarios.ts";
import {initializeMapOne} from "../src/maps/map-01.ts";
import {readFileSync,existsSync} from "node:fs";

test("the same participant configuration accepts all three maps for local and server adapters",async()=>{
 await initializeMapOne();
 for(const id of ["frontier-balanced","frontier-legacy","imported-map-one"]){
  const scenario=configureScenario(id,200,1,1),players=[{id:"a",nick:"A"},...createAIControllers(1)];
  assert.deepEqual(scenario,configureScenario(id,200,2,0));
  const local=createLocalSession(players,{scenario}),remote=createMatch(players,0,{scenario});
  assert.deepEqual(local.checkpoint(),remote.checkpoint(),id);
  for(let i=1;i<=10;i++){local.advance(i*100);remote.advance(i*100,["a"]);}assert.deepEqual(local.checkpoint(),remote.checkpoint(),id);
 }
 assert.throws(()=>configureScenario("imported-map-one",400,2,0));
 assert.throws(()=>configureScenario("frontier-legacy",200,2,1));
 assert.throws(()=>configureScenario("frontier-balanced",200,2,3));
 assert.equal(configureScenario("frontier-balanced",800,2,2).participants,4);
});

test("extended local/server command parity: construction, housing, religion, fear, market, warehouses, recruitment and movement",()=>{
 const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario=configureScenario("frontier-balanced",200,2,0);
 const local=createLocalSession(players,{scenario}),remote=createMatch(players,0,{scenario});
 function order(c,allowRejected=false){
  let a,b;try{local.command(c);}catch(e){a=e;}try{remote.command(0,c);}catch(e){b=e;}
  assert.equal(a?.status,b?.status);assert.equal(a?.message,b?.message);assert.deepEqual(local.checkpoint(),remote.checkpoint(),c.type);
  if(a&&!allowRejected)throw a;return !a;
 }
 const start=local.snapshot(),keep=start.entities.find(e=>e.side===0&&e.type==="keep"),barracks=start.entities.find(e=>e.side===0&&e.type==="barracks"),storage=start.entities.find(e=>e.side===0&&e.type==="stockpile");
 function build(type){for(let dy=-375;dy<=375;dy+=50)for(let dx=-375;dx<=375;dx+=50){if(order({type:"build",building:type,x:keep.x+dx,y:keep.y+dy},true))return local.snapshot().entities.filter(e=>e.side===0&&e.type===type).at(-1);}assert.fail("no placement for "+type);}
 order({type:"set-tax",tax:"low"});order({type:"set-ration",ration:1.5});
 const hovel=build("hovel");assert.equal(local.snapshot().players[0].housing,start.players[0].housing+8);
 const chapel=build("chapel"),good=build("good");assert.ok(chapel&&good);
 assert.ok(local.checkpoint().sides[0].economy.fearObjects.some(o=>o.id===good.id));
 const market=build("market");order({type:"trade",building:market.id,resource:"wood",quantity:1,direction:"buy"});
 order({type:"set-market-order",building:market.id,resource:"wood",buy:10,sell:100});
 const old=local.snapshot().entities.filter(e=>e.storageParentId===storage.id).map(e=>e.id);
 assert.ok(storageExpansionPoints(storage,local.snapshot().entities.filter(e=>e.id===storage.id||e.storageParentId===storage.id)).some(p=>order({type:"expand-storage",building:storage.id,...p},true)));assert.equal(local.snapshot().entities.filter(e=>e.storageParentId===storage.id).length,old.length+1);
 order({type:"undo-build"});assert.deepEqual(local.snapshot().entities.filter(e=>e.storageParentId===storage.id).map(e=>e.id),old);
 order({type:"set-worksite",building:chapel.id,enabled:false});
 order({type:"recruit",building:barracks.id,unit:"archers"});
 const unit=local.snapshot().entities.find(e=>e.side===0&&e.type==="spearmen");
 order({type:"stance",ids:[unit.id],stance:"aggressive"});order({type:"move",ids:[unit.id],x:unit.x+125,y:unit.y+75});
 for(let i=1;i<=80;i++){local.advance(i*100);remote.advance(i*100,["a","b"]);if(i%10===0)assert.deepEqual(local.checkpoint(),remote.checkpoint());}
 order({type:"demolish",building:hovel.id});assert.equal(local.snapshot().players[0].housing,start.players[0].housing);
});

test("browser bootstrap and transports do not own an alternative world or simulation",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const main=read("src/main.ts"),world=read("src/engine/world.ts"),local=read("src/runtime/local-runtime.ts"),remote=read("src/multiplayer/shared-runtime.ts"),runtime=read("src/runtime/game-runtime.ts");
 assert.doesNotMatch(main,/createSimulation\(|advanceSimulation\(|advanceWorldFrame\(|attachConstruction\(|createBotLord/);
 assert.doesNotMatch(world,/options.empty|activeMap.start|createCombatUnits\(layers.actors/);
 assert.ok(!existsSync(new URL("../src/engine/bot-lord.ts",import.meta.url)));
 assert.ok(!existsSync(new URL("../src/engine/bot-economy.ts",import.meta.url)));
 assert.match(local,/createLocalSession\(participants/);assert.match(remote,/launchGameRuntime\(runtime\)/);assert.match(read("src/menu.ts"),/launchGameRuntime\(await prepareLocalRuntime/);
 assert.match(runtime,/await import\("\.\.\/main"\)/);
 assert.match(main,/runtime.command\(command\)/);assert.doesNotMatch(remote,/advanceSimulation|createGameSession|MATCH_BUILDINGS/);
});
