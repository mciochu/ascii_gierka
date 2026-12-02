import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldToCell} from "../src/engine/grid.ts";
import {buildingPlatform} from "../src/engine/building-platforms.ts";
import {projectSpatialPoint,KEEP_HEIGHT} from "../src/engine/building-geometry.ts";
import {pickKeepSurface,keepRoofPoint,pickVisibleUnit,unitScreenCenter} from "../src/engine/selection.ts";
import {depthSortKey} from "../src/engine/depth-order.ts";
import {canStrike} from "../src/engine/unit-ai.ts";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}],scenario={id:"frontier-balanced",size:200,participants:2};
const own=(s,type)=>s.checkpoint().entities.filter(e=>e.side===0&&e.type===type);
const fresh=()=>createGameSession(players,0,{scenario});
test("shared session queues three archers, transfers instantly through the door, restores en route and exits",()=>{
 let s=fresh(),t=0;const keep=own(s,"keep")[0],lord=own(s,"lord")[0],archers=own(s,"archers").slice(0,3);
 assert.equal(archers.length,3);assert.equal(lord.heightZ,75);assert.equal(lord.platformId,keep.id+":roof");
 s.command(0,{type:"garrison",ids:archers.map(e=>e.id),building:keep.id});
 const platform=buildingPlatform(keep),arrivals=new Set();let restored=false;
 for(let i=0;i<350;i++){
  s.advance(t+=100,["a","b"]);const a=own(s,"archers").filter(e=>archers.some(x=>x.id===e.id));
  for(const u of a){
   assert.ok(u.heightZ===undefined||u.heightZ===75,"no intermediate stair height");
   if(u.heightZ===75&&!arrivals.has(u.id)){
    assert.deepEqual([u.x,u.y],[platform.landing.x,platform.landing.y]);arrivals.add(u.id);
   }
  }
  if(!restored&&a.some(e=>e.platformTravel?.phase==="gate")){const cp=s.checkpoint();s=restoreGameSession(cp,t);assert.deepEqual(s.checkpoint().entities,cp.entities);restored=true;}
  if(a.every(e=>e.heightZ===75&&!e.platformTravel))break;
 }
 assert.equal(arrivals.size,3);assert.ok(restored);
 const a=own(s,"archers").filter(e=>archers.some(x=>x.id===e.id));assert.ok(a.every(e=>e.heightZ===75&&!e.platformTravel));assert.equal(new Set(a.map(e=>e.x+":"+e.y)).size,3);
 const goal={x:keep.x+37.5,y:keep.y+12.5};
 s.command(0,{type:"garrison",ids:[lord.id],building:keep.id,point:goal});
 for(let i=0;i<100;i++)s.advance(t+=100,["a","b"]);
 const moved=own(s,"lord")[0];assert.notDeepEqual([moved.x,moved.y],[lord.x,lord.y]);assert.equal(moved.heightZ,75);
 s.command(0,{type:"move",ids:[lord.id],x:keep.x+12.5,y:keep.y+212.5});
 let wasOnRoof=true,sawExit=false;
 for(let i=0;i<180;i++){s.advance(t+=100,["a","b"]);const u=own(s,"lord")[0];assert.ok(u.heightZ===75||u.heightZ===undefined);if(wasOnRoof&&!u.platformId){assert.deepEqual([u.x,u.y],[platform.approach.x,platform.approach.y]);sawExit=true;}wasOnRoof=!!u.platformId;}
 assert.ok(sawExit);
 const exited=own(s,"lord")[0];assert.equal(exited.platformId,undefined);assert.equal(exited.heightZ,undefined);
 const cp=s.checkpoint(),grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 assert.ok(worldToCell(grid,exited).walkable);
});
test("roof hit test and depth order distinguish roof, foreground and background",()=>{
 const s=fresh(),keep=own(s,"keep")[0],lord=own(s,"lord")[0],grid=createScenarioGrid(scenario);
 const camera={position:{x:0,y:0},pivot:{x:keep.x,y:keep.y},zoom:1};
 const rise=Math.max(0,worldToCell(grid,keep).elevation)*grid.heightStep;
 for(const flat of [false,true]){
  const cam={...camera,flat},goal={x:keep.x+25,y:keep.y-25};
  const p=projectSpatialPoint({...goal,z:rise+KEEP_HEIGHT},cam);
  assert.equal(pickKeepSurface([keep],grid,cam,p)?.id,keep.id);
  const inverse=keepRoofPoint(keep,grid,cam,p);assert.ok(inverse&&Math.hypot(inverse.x-goal.x,inverse.y-goal.y)<1e-6);
  assert.equal(pickVisibleUnit([keep,lord],grid,cam,flat,unitScreenCenter(lord,grid,cam,flat),12)?.id,lord.id);
 }
 const b={x:keep.x,y:keep.y,id:keep.id,barrier:"body",height:75,width:200,depth:200};
 const z=keep.x+keep.y;
 assert.ok(depthSortKey({x:keep.x-110,y:keep.y-110,z:0},[b],false)<z);
 assert.ok(depthSortKey({x:keep.x+110,y:keep.y+110,z:0},[b],false)>z+.25);
 assert.equal(depthSortKey({x:lord.x,y:lord.y,z:75,platformZ:75,platformId:lord.platformId},[b],false),z+.125);
});
test("ground melee cannot hit a roof occupant and opaque keep blocks ground arrows",()=>{
 const s=fresh(),keep=own(s,"keep")[0],lord=own(s,"lord")[0],cp=s.checkpoint(),grid=createScenarioGrid(scenario);
 for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 const a={...lord,team:"enemy",x:lord.x,y:lord.y,heightZ:undefined,garrisonId:undefined,garrisonType:undefined,platformId:undefined,unitClass:"spearmen",attackRange:500};
 assert.equal(canStrike(grid,a,lord),false);
 const archer={...a,x:keep.x-125,y:keep.y,unitClass:"archers",attackRange:500};
 const enemy={...a,team:"player",x:keep.x+125,y:keep.y};
 assert.equal(canStrike(grid,archer,enemy),false);
 assert.equal(canStrike(grid,{...lord,unitClass:"archers",attackRange:500},enemy),true);
});
test("legacy five-cell save expands without deleting other units or buildings",()=>{
 const cp=fresh().checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),lord=cp.entities.find(e=>e.side===0&&e.type==="lord");
 const grid=createScenarioGrid(scenario),old={col:keep.footprintCol+1,row:keep.footprintRow+1,width:5,height:5};
 cp.changes=cp.changes.flatMap(([i,t])=>{
  if(t.structureId!==keep.id)return [[i,t]];
  if(t.col>=old.col&&t.col<old.col+5&&t.row>=old.row&&t.row<old.row+5){delete t.structureHeight;return [[i,t]];}
  return [];
 });
 Object.assign(keep,{footprintCol:old.col,footprintRow:old.row,footprintWidth:5,footprintHeight:5,width:5,height:5,size:5,x:(old.col+2.5)*25,y:(old.row+2.5)*25});
 const approach=buildingPlatform(keep).approach;
 Object.assign(lord,{x:approach.x,y:approach.y,garrisonId:undefined,garrisonType:undefined,platformId:undefined,heightZ:undefined});
 const s=restoreGameSession(cp,0),after=s.checkpoint();assert.equal(after.entities.length,cp.entities.length);
 const newKeep=after.entities.find(e=>e.id===keep.id);assert.equal(newKeep.footprintWidth,8);assert.equal(newKeep.footprintHeight,8);
 assert.deepEqual(after.entities.filter(e=>e.kind==="building"&&e.id!==keep.id),cp.entities.filter(e=>e.kind==="building"&&e.id!==keep.id));
 assert.ok(after.changes.filter(([,t])=>t.structureId===keep.id).every(([,t])=>t.structureHeight===75));
});

test("blocked entrance rejects entry without leaving a stale reservation",async()=>{
 const {issuePlatformOrder}=await import("../src/engine/building-platforms.ts");
 const s=fresh(),cp=s.checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),unit=cp.entities.find(e=>e.side===0&&e.type==="archers");
 const grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 worldToCell(grid,buildingPlatform(keep).approach).walkable=false;
 assert.equal(issuePlatformOrder(grid,cp.entities,[unit],keep),0);
 assert.equal(unit.platformTravel,undefined);assert.equal(unit.garrisonTargetId,undefined);
});

test("waiting at the door can be cancelled by a ground move; king can return after exit",()=>{
 const s=fresh(),keep=own(s,"keep")[0],archer=own(s,"archers")[0],lord=own(s,"lord")[0];
 let t=0;
 s.command(0,{type:"garrison",ids:[archer.id],building:keep.id});
 assert.ok(own(s,"archers")[0].platformTravel);
 s.command(0,{type:"move",ids:[archer.id],x:keep.x+175,y:keep.y+175});
 assert.equal(own(s,"archers")[0].platformTravel,undefined);
 s.command(0,{type:"move",ids:[lord.id],x:keep.x+12.5,y:keep.y+212.5});
 for(let i=0;i<180;i++)s.advance(t+=100,["a","b"]);
 assert.equal(own(s,"lord")[0].platformId,undefined);
 s.command(0,{type:"garrison",ids:[lord.id],building:keep.id});
 for(let i=0;i<250;i++)s.advance(t+=100,["a","b"]);
 assert.equal(own(s,"lord")[0].platformId,keep.id+":roof");
 assert.equal(own(s,"lord")[0].heightZ,75);
});

test("keep destruction clears every platform and all entry orders without overlapping survivors",()=>{
 const s=fresh(),keep=own(s,"keep")[0],archer=own(s,"archers")[0],lord=own(s,"lord")[0];
 s.command(0,{type:"garrison",ids:[archer.id],building:keep.id});
 const cp=s.checkpoint();cp.entities.find(e=>e.id===keep.id).health=0;
 const r=restoreGameSession(cp,0);r.advance(100,["a","b"]);
 const after=r.checkpoint();
 assert.ok(!after.entities.some(e=>e.id===keep.id||e.platformId===keep.id+":roof"||e.platformTravel?.buildingId===keep.id||e.garrisonId===keep.id||e.garrisonTargetId===keep.id));
 assert.ok(after.entities.some(e=>e.id===lord.id&&e.health>0));
 assert.ok(!after.changes.some(([,tile])=>tile.structureId===keep.id));
});

test("a new ground movement order can interrupt an active roof route without snapping",()=>{
 const s=fresh(),keep=own(s,"keep")[0],lord=own(s,"lord")[0];let t=0;
 s.command(0,{type:"garrison",ids:[lord.id],building:keep.id,point:{x:keep.x+62.5,y:keep.y-62.5}});
 s.advance(t+=100,["a","b"]);
 const moving=own(s,"lord")[0];assert.equal(moving.platformTravel.phase,"roof");
 s.command(0,{type:"move",ids:[lord.id],x:keep.x+12.5,y:keep.y+212.5});
 const next=own(s,"lord")[0];
 assert.equal(next.platformTravel.phase,"exit-wait");
 assert.deepEqual([next.x,next.y,next.heightZ],[moving.x,moving.y,moving.heightZ]);
 for(let i=0;i<220;i++)s.advance(t+=100,["a","b"]);
 assert.equal(own(s,"lord")[0].platformId,undefined);
});

test("old mid-stair saves migrate to flat roof travel without losing their unit",()=>{
 const cp=fresh().checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),unit=cp.entities.find(e=>e.side===0&&e.type==="archers"),p=buildingPlatform(keep);
 const target=p.cells.find(c=>c.x!==p.landing.x&&c.y===p.landing.y);
 Object.assign(unit,{x:p.gate.x,y:p.gate.y-10,heightZ:20,platformId:p.id,garrisonId:keep.id,garrisonType:"keep",garrisonTargetId:keep.id,platformTravel:{buildingId:keep.id,phase:"enter",destination:target,route:[{...p.gate,z:37.5},p.landing,target]}});
 const r=restoreGameSession(cp,0),u=own(r,"archers").find(e=>e.id===unit.id);
 assert.equal(u.heightZ,75);assert.equal(u.platformId,p.id);assert.equal(u.platformTravel,undefined);assert.equal(u.health,unit.health);
});
