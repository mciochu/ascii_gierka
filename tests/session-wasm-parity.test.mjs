import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {initRustEngine,rustEngineReady} from "../src/engine/rust-engine.ts";
import {createLocalSession} from "../src/engine/local-session.mjs";
import {createMatch} from "../bin/match.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
test("Rust/WASM local and server sessions have identical four-faction state after commands, AI and save/reload",async()=>{
 await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));assert.ok(rustEngineReady());
 const players=[{id:"a",nick:"A"},{id:"b",nick:"B"},{id:"c",nick:"C",controller:"ai"},{id:"d",nick:"D",controller:"ai"}];
 const scenario={id:"frontier-balanced",size:200,participants:4};
 let local=createLocalSession(players,{scenario});const server=createMatch(players,0,{scenario});
 function order(side,c){local.commandFor(side,c);server.command(side,c);}
 const start=local.snapshot();const u=start.entities.find(e=>e.side===0&&e.type==="spearmen");
 order(0,{type:"set-tax",tax:"low"});order(0,{type:"set-ration",ration:1.5});order(1,{type:"set-tax",tax:"high"});order(0,{type:"move",ids:[u.id],x:u.x+150,y:u.y+100});
 const keep=start.entities.find(e=>e.side===0&&e.type==="keep");let placed=false;
 for(let dx=-250;dx<=250&&!placed;dx+=25)for(let dy=-250;dy<=250&&!placed;dy+=25){const c={type:"build",building:"wall-low",x:keep.x+dx,y:keep.y+dy};try{server.command(0,c);local.commandFor(0,c);placed=true;}catch(error){if(error.status!==400)throw error;}}
 assert.ok(placed);
 for(let i=1;i<=360;i++){local.advance(i*100);server.advance(i*100,players.map(p=>p.id));if(i%30===0)assert.equal(hash(local.checkpoint()),hash(server.checkpoint()));}
 const cp=JSON.parse(JSON.stringify(local.checkpoint()));local=createLocalSession(players,{scenario,checkpoint:cp,now:36000});assert.equal(hash(local.checkpoint()),hash(server.checkpoint()));
 order(0,{type:"surrender"});assert.equal(hash(local.checkpoint()),hash(server.checkpoint()));assert.equal(server.phase,"playing");
});
