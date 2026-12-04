import test from "node:test";
import assert from "node:assert/strict";
import {createLocalSession} from "../src/engine/local-session.mjs";
import {createMatch} from "../bin/match.mjs";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
test("local headless adapter and server session replay identical commands and views",()=>{
 const local=createLocalSession(players),server=createMatch(players,0);
 const start=local.snapshot();assert.deepEqual(start,server.snapshot(0));
 const unit=start.entities.find(e=>e.side===0&&e.type==="spearmen");
 const orders=[{type:"set-tax",tax:"low"},{type:"set-ration",ration:1.5},{type:"stance",ids:[unit.id],stance:"aggressive"},{type:"move",ids:[unit.id],x:unit.x+100,y:unit.y}];
 for(const c of orders){local.command(c);server.command(0,c);assert.deepEqual(local.snapshot(),server.snapshot(0));}
 for(let i=1;i<=100;i++){local.advance(i*100);server.advance(i*100,["a","b"]);assert.deepEqual(local.snapshot(),server.snapshot(0));}
});
test("economy controls are scoped to authenticated player and validate input",()=>{
 const server=createMatch(players,0),a=server.snapshot(0),b=server.snapshot(1);
 const worksite=a.players[0].economy.worksites[0];
 assert.ok(worksite);
 server.command(0,{type:"set-tax",tax:"high"});
 server.command(0,{type:"set-ration",ration:0.5});
 server.command(0,{type:"set-worksite",building:worksite.id,enabled:false});
 const next=server.snapshot(0);
 assert.equal(next.players[0].economy.tax,"high");
 assert.equal(next.players[0].economy.ration,0.5);
 assert.equal(next.players[0].economy.worksites.find(w=>w.id===worksite.id).enabled,false);
 assert.equal(next.players[1].economy,undefined);
 assert.deepEqual(server.snapshot(1).players[1].economy,b.players[1].economy);
 assert.throws(()=>server.command(1,{type:"set-worksite",building:worksite.id,enabled:true}),{status:403});
 assert.throws(()=>server.command(0,{type:"set-ration",ration:3}));
 assert.throws(()=>server.command(0,{type:"set-tax",tax:"invalid"}));
});

test("browser startup rejects a missing shared runtime before world initialization", async () => {
 const {readFileSync}=await import("node:fs");
 const {runInNewContext}=await import("node:vm");const ts=(await import("typescript")).default;
 const main=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
 const startup=main.slice(main.indexOf("function ensureSessionPrepared"),main.indexOf("let sessionState="));
 assert.match(startup,/ensureSessionPrepared\(preparedRuntime\);/);
 const script=ts.transpileModule(startup,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 assert.throws(()=>runInNewContext(script,{takeGameRuntime:()=>undefined}),/Nie przygotowano wspólnej sesji/);
 for(const mode of ["local","remote"])assert.doesNotThrow(()=>runInNewContext(script,{takeGameRuntime:()=>({mode})}));
 });

test("browser frame renders snapshots without ticking a second simulation", async () => {
 const {readFileSync}=await import("node:fs");
 const main=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
 const frame=main.match(/app\.ticker\.add\(\(ticker\) => \{([\s\S]*?)\n\}\);/)?.[1];
 assert.ok(frame, "browser frame callback");
 assert.match(frame,/replicatedWorld\?\.interpolate\(deltaSeconds,flatProjection,cameraQuarter\)/);
 assert.doesNotMatch(frame,/\b(?:advanceSimulation|advanceWorldFrame|advanceBotLord|updateCombat)\s*\(/);
});
