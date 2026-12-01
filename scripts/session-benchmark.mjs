import {readFile} from "node:fs/promises";
import {initRustEngine} from "../src/engine/rust-engine.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {unitCombatStats} from "../src/engine/warfare.ts";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
const size=Number(process.argv[2]??200),count=Number(process.argv[3]??2),army=Number(process.argv[4]??20);
const players=Array.from({length:count},(_,i)=>({id:"p"+i,nick:"P"+i}));
const scenario={id:"frontier-balanced",size,participants:count},start=performance.now();
let s=createGameSession(players,0,{scenario}),cp=s.checkpoint(),grid=createScenarioGrid(scenario);
const ids=new Set(cp.entities.filter(e=>e.kind==="unit").map(e=>Math.floor(e.x/25)+":"+Math.floor(e.y/25)));
for(let side=0;side<count;side++){
 const keep=cp.entities.find(e=>e.side===side&&e.type==="keep"),team=keep.team,stats=unitCombatStats("spearmen");let remaining=army-cp.entities.filter(e=>e.side===side&&e.kind==="unit").length;
 for(let dy=-20;dy<=20&&remaining>0;dy++)for(let dx=-20;dx<=20&&remaining>0;dx++){
  const col=Math.floor(keep.x/25)+dx,row=Math.floor(keep.y/25)+dy,t=grid.tiles[row*size+col],key=col+":"+row;
  if(!t?.walkable||ids.has(key)||cp.changes.some(([i,x])=>i===row*size+col&&!x.walkable))continue;
  cp.entities.push({id:"e"+(++cp.serial),kind:"unit",type:"spearmen",unitClass:"spearmen",team,side,x:col*25+12.5,y:row*25+12.5,health:stats.health,maxHealth:stats.health,attackDamage:stats.damage,attackRange:stats.range,moveSpeed:stats.speed,size:1,stance:"defensive"});ids.add(key);remaining--;
 }
}
s=restoreGameSession(cp,0);const initMs=performance.now()-start;
for(const p of players){const side=s.sideOf(p.id),v=s.snapshot(side),u=v.entities.filter(e=>e.kind==="unit"&&e.side===side).slice(0,64),keep=v.entities.find(e=>e.side===side&&e.type==="keep");s.command(side,{type:"move",ids:u.map(e=>e.id),x:keep.x+200,y:keep.y+200});}
const samples=[],snap=[],bytes=[];for(let i=1;i<=150;i++){let t=performance.now();s.advance(i*100,players.map(p=>p.id));samples.push(performance.now()-t);t=performance.now();const v=s.snapshot(0);snap.push(performance.now()-t);bytes.push(Buffer.byteLength(JSON.stringify(v)));}
const stats=a=>({meanMs:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2),p95Ms:+([...a].sort((x,y)=>x-y)[Math.floor(a.length*.95)]).toFixed(2),maxMs:+Math.max(...a).toFixed(2)});
console.log(JSON.stringify({size,count,units:s.snapshot(0).entities.filter(e=>e.kind==="unit").length,initMs:+initMs.toFixed(2),tick:stats(samples),snapshot:stats(snap),meanFullSnapshotBytes:Math.round(bytes.reduce((x,y)=>x+y,0)/bytes.length),rssMiB:Math.round(process.memoryUsage().rss/1048576),scope:"Headless Rust/WASM session CPU, not browser FPS or WebSocket delta throughput."}));
