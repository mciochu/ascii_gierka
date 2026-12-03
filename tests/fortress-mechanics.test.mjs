import {advancePlatforms,buildingPlatform} from "../src/engine/building-platforms.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {applyFortificationToTile} from "../src/engine/fortifications.ts";
import {issueGarrisonCore,advanceGarrisons,assignMiningCore,advanceMining,MINING_SECONDS,MINING_DAMAGE,releaseGarrisonCore,requestGarrisonExit} from "../src/engine/fortress-work.ts";
import {advanceWorldFrame} from "../src/engine/game-core.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {orderStop} from "../src/engine/orders.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createLocalSession} from "../src/engine/local-session.mjs";
const scenario={id:"frontier-balanced",size:200,participants:2},players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
function wall(grid,id,col,row,team="player",hp=360){const e={id,kind:"building",team,structureType:"wall-high",fortificationKind:"wall-high",gridCol:col,gridRow:row,health:hp,maxHealth:hp,...worldPositionForCell(grid,col,row)};assert.ok(applyFortificationToTile(grid,e));return e;}
function unit(grid,id,col,row,team="player",type="archers"){return {id,kind:"unit",team,unitClass:type,health:60,maxHealth:60,moveSpeed:76,attackDamage:0,attackRange:26,stance:"stand-ground",...worldPositionForCell(grid,col,row)};}
const grid=()=>createScenarioGrid(scenario);
function frame(g,entities){let cursor=0;const context={grid:g,entities,fireSystem:createFireSystemState(),projectiles:[],hooks:{launch:()=>{},fearMultiplier:()=>1}};return dt=>{cursor=advanceWorldFrame(context,dt,cursor,{removeDefeated:()=>{},completeMoat:()=>false,fillMoat:()=>{}});};}
test("a soldier ascends via a stair then traverses four connected crowns without making ground tiles walkable",()=>{
 const g=grid(),walls=[0,1,2,3].map(i=>wall(g,"w"+i,40+i,30));
 const stair={id:"stair",kind:"building",team:"player",structureType:"stairs",health:100,...worldPositionForCell(g,40,31)},u=unit(g,"u",40,32),entities=[...walls,stair,u],advance=frame(g,entities);
 assert.match(issueGarrisonCore(g,entities,[u],walls[0]),/wchodzą/);
 for(let i=0;i<80;i++)advance(.1);assert.equal(u.garrisonId,"w0");
 assert.match(issueGarrisonCore(g,entities,[u],walls[3]),/wchodzą/);
 advance(.1);advance(.1);assert.equal(u.garrisonId,"w0");assert.ok(u.x>walls[0].x&&u.x<walls[1].x);
 for(let i=0;i<80;i++)advance(.1);assert.equal(u.garrisonId,"w3");assert.equal(u.platformTravel,undefined);
 for(const w of walls)assert.equal(worldToCell(g,w).walkable,false);
});
test("crown routes permit occupied cells but not gaps; destruction cancels without dropping the soldier",()=>{
 const g=grid(),a=wall(g,"a",40,30),b=wall(g,"b",41,30),c=wall(g,"c",42,30),d=wall(g,"d",44,30),u=unit(g,"u",40,30),block=unit(g,"block",41,30);
 u.garrisonId=a.id;block.garrisonId=b.id;const es=[a,b,c,d,u,block];
 issueGarrisonCore(g,es,[u],d);assert.equal(u.platformTravel,undefined);
 issueGarrisonCore(g,es,[u],b);assert.deepEqual(u.platformTravel.links,["b"]);
 for(let i=0;i<20;i++)advancePlatforms(g,es,.1);assert.equal(u.garrisonId,b.id);assert.equal(u.x,block.x);assert.equal(u.y,block.y);
 issueGarrisonCore(g,es,[u],a);for(let i=0;i<20;i++)advancePlatforms(g,es,.1);assert.equal(u.garrisonId,a.id);
 issueGarrisonCore(g,es,[u],c);assert.deepEqual(u.platformTravel.links,["b","c"]);
 advancePlatforms(g,es,.1);b.health=0;releaseGarrisonCore(g,es,b);assert.equal(u.garrisonId,"a");assert.equal(u.platformTravel,undefined);assert.equal(u.x,a.x);
});
test("soldier walks back along crowns to a stair, and needs another exit if it is destroyed",()=>{
 const g=grid(),a=wall(g,"a",40,30),b=wall(g,"b",41,30),u=unit(g,"u",41,30);
 const stair={id:"stairs",team:"player",kind:"building",structureType:"stairs",health:100,...worldPositionForCell(g,40,31)};
 u.garrisonId=b.id;
 const entities=[a,b,stair,u],advance=frame(g,entities);
 assert.ok(requestGarrisonExit(g,entities,u));
 assert.deepEqual(u.platformTravel.links,[a.id]);
 assert.equal(u.x,b.x);
 let steps=0;
 while(u.garrisonId!==a.id&&steps++<20){
  const before={x:u.x,y:u.y};advance(.1);
  assert.ok(Math.hypot(u.x-before.x,u.y-before.y)<=7.601);
 }
 assert.equal(u.garrisonId,a.id);
 stair.health=0;for(let i=0;i<4;i++)advance(.1);
 assert.equal(u.garrisonId,a.id);assert.equal(u.platformTravel,undefined);
 assert.equal(requestGarrisonExit(g,entities,u),false);
 stair.health=100;
 assert.ok(requestGarrisonExit(g,entities,u));
 for(let i=0;i<20;i++)advance(.1);
 assert.equal(u.garrisonId,undefined);assert.equal(u.y,stair.y);
});
test("miner must reach a valid approach and work continuously, cancels and cannot mine friendly buildings",()=>{
 const g=grid(),w=wall(g,"wall",40,30,"enemy",600),u=unit(g,"miner",40,35,"player","miners"),friendly=wall(g,"friend",45,30),es=[w,u,friendly],advance=frame(g,es);
 assert.equal(assignMiningCore(g,u,friendly),false);assert.equal(assignMiningCore(g,u,w),true);
 advance(.1);assert.equal(u.miningProgress,0);assert.equal(w.health,600);
 for(let i=0;i<70;i++)advance(.1);assert.ok(u.miningProgress>0);assert.equal(w.health,600);
 orderStop(u);for(let i=0;i<140;i++)advance(.1);assert.equal(w.health,600);
 assert.equal(assignMiningCore(g,u,w),true);
 for(let i=0;i<Math.round(MINING_SECONDS*10)+40;i++)advance(.1);
 assert.equal(w.health,600-MINING_DAMAGE);assert.equal(u.miningTargetId,undefined);
});
test("mining orders use the same local and remote state; save/reload retains progress and collapse frees the tile",()=>{
 let remote=createGameSession(players,0,{scenario});
 const cp=remote.checkpoint(),keep=cp.entities.find(e=>e.side===1&&e.type==="keep"),g=createScenarioGrid(scenario);
 for(const [i,t] of cp.changes)g.tiles[i]={...t};
 const anchor=worldToCell(g,keep);let cell;
 for(let dy=-18;dy<=18&&!cell;dy++)for(let dx=-18;dx<=18&&!cell;dx++){const t=g.tiles[(anchor.row+dy)*g.columns+anchor.col+dx],q=g.tiles[(anchor.row+dy+1)*g.columns+anchor.col+dx];if(t?.buildable&&t.walkable&&q?.walkable&&!t.structureId&&!q.structureId&&cp.entities.every(e=>Math.hypot(e.x-(t.col+.5)*25,e.y-(t.row+.5)*25)>100))cell=t;}
 assert.ok(cell);
 remote.command(1,{type:"build",building:"wall-low",...worldPositionForCell(g,cell.col,cell.row)});
 const state=remote.checkpoint(),w=state.entities.find(e=>e.side===1&&e.type==="wall-low"),p=worldPositionForCell(g,cell.col,cell.row+1),id="e"+(++state.serial);
 state.entities.push({id,side:0,kind:"unit",type:"miners",unitClass:"miners",team:"player",health:60,maxHealth:60,attackDamage:12,attackRange:26,moveSpeed:76,stance:"defensive",size:1,...p});
 remote=restoreGameSession(state,0);let local=createLocalSession(players,{checkpoint:state});
 const command={type:"attack",ids:[id],target:w.id};remote.command(0,command);local.command(command);
 assert.throws(()=>remote.command(1,command),{status:403});
 for(let i=1;i<=60;i++){remote.advance(i*100,["a","b"]);local.advance(i*100);}
 assert.deepEqual(local.checkpoint(),remote.checkpoint());
 const saved=remote.checkpoint();assert.ok(saved.entities.find(e=>e.id===id).miningProgress>0);
 remote=restoreGameSession(saved,6000);local=createLocalSession(players,{checkpoint:saved,now:6000});
 assert.equal(remote.snapshot(1).entities.find(e=>e.id===id)?.miningProgress,undefined);
 for(let i=61;i<=160;i++){remote.advance(i*100,["a","b"]);local.advance(i*100);}
 assert.deepEqual(local.checkpoint(),remote.checkpoint());assert.ok(!remote.snapshot(0).entities.some(e=>e.id===w.id));assert.ok(!remote.checkpoint().changes.some(([,t])=>t.fortificationId===w.id));
});

test("wall platform is a real one-cell surface, but unsupported walls cannot be entered from ground",()=>{
 const g=grid(),w=wall(g,"w",40,30),u=unit(g,"u",40,32),es=[w,u],advance=frame(g,es);
 assert.equal(buildingPlatform(w).cells.length,1);
 assert.doesNotMatch(issueGarrisonCore(g,es,[u],w),/wchodzą/);
 const stair={id:"stairs",team:"player",kind:"building",structureType:"stairs",health:100,...worldPositionForCell(g,40,31)};
 es.push(stair);assert.match(issueGarrisonCore(g,es,[u],w,{x:w.x+2,y:w.y+3}),/wchodzą/);
 for(let i=0;i<80;i++)advance(.1);assert.equal(u.platformId,w.id+":roof");assert.equal(u.heightZ,25);
 assert.equal(u.x,w.x+2);assert.equal(u.y,w.y+3);assert.equal(worldToCell(g,w).walkable,false);
});
