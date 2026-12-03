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
test("shared session admits three archers, transfers instantly through the door, restores en route and exits",()=>{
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

test("direct approach to the door can be cancelled by a ground move; king can return after exit",()=>{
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

test("roof and ground use identical speed, smooth diagonal routing and exact sub-cell targets",async()=>{
 const {platformRoute,issuePlatformOrder,advancePlatforms}=await import("../src/engine/building-platforms.ts");
 const {advanceUnitRoute,unitMovementBudget,installRoute}=await import("../src/engine/movement.ts");
 const cp=fresh().checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),lord=cp.entities.find(e=>e.side===0&&e.type==="lord");
 const grid=createScenarioGrid(scenario),p=buildingPlatform(keep);
 for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 const from={x:lord.x,y:lord.y},goal={x:keep.x+43,y:keep.y-56,z:75};
 const route=platformRoute(p,from,goal,new Set());
 assert.deepEqual(route,[goal],"clear roof permits direct diagonal movement");
 const g={columns:8,rows:8,tileWidth:25,tileHeight:25,heightStep:0,tiles:Array.from({length:64},(_,i)=>({col:i%8,row:Math.floor(i/8),terrain:"sand",elevation:0,walkable:true,buildable:false}))};
 const origin={x:keep.x-100,y:keep.y-100};
 const ground={x:from.x-origin.x,y:from.y-origin.y,moveSpeed:lord.moveSpeed};
 installRoute(ground,[{x:goal.x-origin.x,y:goal.y-origin.y}]);
 assert.equal(issuePlatformOrder(grid,cp.entities,[lord],keep,goal),1);
 for(let i=0;i<100;i++){
  const before={x:lord.x,y:lord.y};
  const budget=unitMovementBudget(ground,.05);
  const result=advanceUnitRoute(g,ground,budget);
  advancePlatforms(grid,cp.entities,.05);
  assert.ok(Math.hypot(lord.x-origin.x-ground.x,lord.y-origin.y-ground.y)<1e-8);
  assert.ok(Math.hypot(lord.x-before.x,lord.y-before.y)<=budget+1e-8);
  assert.equal(lord.heightZ,75);
  if(result==="arrived")break;
 }
 assert.deepEqual([lord.x,lord.y],[goal.x,goal.y]);assert.equal(lord.platformTravel,undefined);
});

test("roof path smoothing respects explicitly blocked geometry and diagonal corners",async()=>{
 const {platformRoute}=await import("../src/engine/building-platforms.ts");
 const {visitSegmentCells}=await import("../src/engine/movement.ts");
 const keep=own(fresh(),"keep")[0],p=buildingPlatform(keep);
 const a=p.cells[0],b=p.cells.at(-1),blocked=p.cells[1];
 const key=p=>Math.floor(p.x/25)+":"+Math.floor(p.y/25);
 const reserved=new Set([key(blocked)]);
 const route=platformRoute(p,a,b,reserved);
 assert.ok(route?.length>1);
 let from=a;
 for(const next of route){
  assert.ok(visitSegmentCells(from,next,25,25,(col,row)=>!reserved.has(col+":"+row)));
  from=next;
 }
 assert.deepEqual(from,b);
});

test("two simultaneous roof orders can cross and share a destination",async()=>{
 const {issuePlatformOrder,advancePlatforms}=await import("../src/engine/building-platforms.ts");
 const cp=fresh().checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),lord=cp.entities.find(e=>e.side===0&&e.type==="lord"),archer=cp.entities.find(e=>e.side===0&&e.type==="archers"),p=buildingPlatform(keep);
 const grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 const a=p.cells[0],c=p.cells[35],d=p.cells[17];
 Object.assign(lord,a);
 Object.assign(archer,c,{platformId:p.id,garrisonId:keep.id,garrisonType:"keep",heightZ:75});
 assert.equal(issuePlatformOrder(grid,cp.entities,[lord],keep,d),1);
 assert.equal(issuePlatformOrder(grid,cp.entities,[archer],keep,d),1);
 for(let i=0;i<100;i++){
  advancePlatforms(grid,cp.entities,.05);
  assert.ok(lord.heightZ===75&&archer.heightZ===75);
 }
 assert.deepEqual([lord.x,lord.y],[d.x,d.y]);assert.deepEqual([archer.x,archer.y],[d.x,d.y]);
 assert.equal(lord.platformTravel,undefined);assert.equal(archer.platformTravel,undefined);
});

test("roof order ignores crossing soldiers and preserves the exact destination",()=>{
 const s=fresh(),keep=own(s,"keep")[0],archer=own(s,"archers")[0],lord=own(s,"lord")[0];
 let t=0;s.command(0,{type:"garrison",ids:[archer.id],building:keep.id});
 for(let i=0;i<350;i++){s.advance(t+=100,["a","b"]);if(own(s,"archers")[0].heightZ===75)break;}
 assert.equal(own(s,"archers")[0].heightZ,75);
 const goal={x:keep.x+37.5,y:keep.y+12.5};
 s.command(0,{type:"garrison",ids:[lord.id],building:keep.id,point:goal});
 assert.deepEqual(own(s,"lord")[0].platformTravel.destination,{...goal,z:75});
 for(let i=0;i<100;i++)s.advance(t+=100,["a","b"]);
 const moved=own(s,"lord")[0];assert.deepEqual([moved.x,moved.y],[goal.x,goal.y]);assert.equal(moved.platformTravel,undefined);
});

test("click-to-roof preserves exact position under every camera rotation and zoom, including occupants",async()=>{
 const {roofOrderAt}=await import("../src/engine/selection.ts");
 const s=fresh(),keep=own(s,"keep")[0],lord=own(s,"lord")[0],grid=createScenarioGrid(scenario);
 const goal={x:keep.x+43,y:keep.y-56};
 const rise=Math.max(0,worldToCell(grid,keep).elevation)*grid.heightStep;
 for(const flat of [false,true])for(const quarter of [0,1,2,3])for(const zoom of [.5,1,2]){
  const camera={position:{x:400,y:300},pivot:{x:keep.x,y:keep.y},zoom,flat,quarter};
  const screen=projectSpatialPoint({...goal,z:rise+KEEP_HEIGHT},camera);
  const target=roofOrderAt([keep],[lord],grid,camera,screen);
  assert.equal(target?.building.id,keep.id);
  assert.ok(Math.hypot(target.point.x-goal.x,target.point.y-goal.y)<1e-8);
 }
 const camera={position:{x:400,y:300},pivot:{x:keep.x,y:keep.y},zoom:1,flat:false};
 const hit=roofOrderAt([keep],[lord],grid,camera,projectSpatialPoint({...goal,z:rise+KEEP_HEIGHT},camera));
 s.command(0,{type:"garrison",ids:[lord.id],building:hit.building.id,point:hit.point});
 for(let i=1;i<=100;i++)s.advance(i*100,["a","b"]);
 const moved=own(s,"lord")[0];assert.ok(Math.hypot(moved.x-goal.x,moved.y-goal.y)<1e-8);assert.equal(moved.platformId,keep.id+":roof");
});
test("ground archer enters and walks to precise roof destination instead of a default slot",()=>{
 const s=fresh(),keep=own(s,"keep")[0],archer=own(s,"archers")[0],goal={x:keep.x+43,y:keep.y-56};
 s.command(0,{type:"garrison",ids:[archer.id],building:keep.id,point:goal});
 assert.deepEqual(own(s,"archers")[0].platformTravel.destination,{...goal,z:75});
 for(let i=1;i<=350;i++){s.advance(i*100,["a","b"]);const u=own(s,"archers")[0];if(u.platformId&&!u.platformTravel)break;}
 const moved=own(s,"archers")[0];assert.equal(moved.platformId,keep.id+":roof");assert.ok(Math.hypot(moved.x-goal.x,moved.y-goal.y)<1e-8);
});

test("whole group approaches the same door directly and forms a square on the roof",()=>{
 const s=fresh(),keep=own(s,"keep")[0],cp=s.checkpoint(),p=buildingPlatform(keep);
 const soldiers=cp.entities.filter(e=>e.side===0&&e.kind==="unit"&&e.type!=="lord").slice(0,12);
 const grid=createScenarioGrid(scenario);for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
 s.command(0,{type:"garrison",ids:soldiers.map(e=>e.id),building:keep.id,point:{x:keep.x+43,y:keep.y-56}});
 const queued=s.checkpoint().entities.filter(u=>soldiers.some(v=>v.id===u.id));
 assert.equal(queued.filter(u=>u.platformTravel).length,soldiers.length);
 assert.ok(queued.every(u=>u.platformTravel.phase==='gate'&&!u.platformTravel.waitingPoint));
 assert.ok(queued.every(u=>JSON.stringify(u.movementQueue?.at(-1)??u.moveTarget)===JSON.stringify({x:p.approach.x,y:p.approach.y})));
 for(let i=1;i<=1000;i++){s.advance(i*100,["a","b"]);if(s.checkpoint().entities.filter(u=>soldiers.some(v=>v.id===u.id)).every(u=>u.platformId===p.id&&!u.platformTravel))break;}
 const arrived=s.checkpoint().entities.filter(u=>soldiers.some(v=>v.id===u.id));
 assert.ok(arrived.every(u=>u.platformId===p.id&&!u.platformTravel),JSON.stringify(arrived.map(u=>[u.id,u.platformTravel?.phase,u.x,u.y])));
 assert.equal(new Set(arrived.map(u=>Math.floor(u.x/25)+":"+Math.floor(u.y/25))).size,soldiers.length);
 assert.equal(new Set(arrived.map(u=>u.x)).size,3);assert.equal(new Set(arrived.map(u=>u.y)).size,3);
});

test("entry and exit may use the same doorway at the same time without unit blockers",()=>{
 const s=fresh(),keep=own(s,"keep")[0],lord=own(s,"lord")[0],archers=own(s,"archers");
 const p=buildingPlatform(keep),goal={x:keep.x+43,y:keep.y-56};
 s.command(0,{type:"garrison",ids:archers.map(e=>e.id),building:keep.id,point:goal});
 s.command(0,{type:"move",ids:[lord.id],x:keep.x+12.5,y:keep.y+212.5});
 for(let i=1;i<=200;i++)s.advance(i*100,["a","b"]);
 assert.equal(own(s,"lord")[0].platformId,undefined);
 const a=own(s,"archers");assert.ok(a.every(u=>u.platformId===p.id&&!u.platformTravel));assert.equal(new Set(a.map(u=>u.x+":"+u.y)).size,a.length);
});

test("every declared deck has exact point picking in all camera orientations",async()=>{
 const {spatialBuildingGeometry,projectSpatialPoint}=await import("../src/engine/building-geometry.ts");
 const {roofOrderAt}=await import("../src/engine/selection.ts");
 const {createWorldGrid}=await import("../src/engine/grid.ts");
 const grid=createWorldGrid(32);for(const t of grid.tiles)t.elevation=0;
 for(const [type,size] of Object.entries({keep:8,watchtower:3,towers:4,"tower-defense":5,"tower-square":6,"tower-round":6,"wall-high":1,"wall-low":1,"gate-small":1,"gate-large":1})){
  const b={id:type,kind:"building",structureType:type,team:"player",health:100,x:400+size%2*12.5,y:400+size%2*12.5,footprintWidth:size,footprintHeight:size};
  const model=spatialBuildingGeometry(type,size,size),u={id:"u",kind:"unit",unitClass:"archers",team:"player",health:100};
  assert.ok(model.platforms[0].cells.length,type);
  for(const c of model.platforms[0].cells)for(const flat of [false,true])for(const quarter of [0,1,2,3])for(const zoom of [.5,1,2]){
   const camera={position:{x:400,y:300},pivot:b,zoom,flat,quarter};
   const point={x:b.x+c.x,y:b.y+c.y,z:c.z},screen=projectSpatialPoint(point,camera),hit=roofOrderAt([b],[u],grid,camera,screen);
   assert.equal(hit?.building.id,b.id,type);assert.ok(Math.hypot(hit.point.x-point.x,hit.point.y-point.y)<1e-8,type);
  }
 }
 for(const type of ["hovel","bakery","cathedral","mill"])assert.equal(spatialBuildingGeometry(type,4,4),undefined);
});
test("400 soldiers enter and occupy every legal cell of the keep and both tower shapes without queues",async()=>{
 const {issuePlatformOrder,advancePlatforms,buildingPlatform}=await import("../src/engine/building-platforms.ts");
 const {createWorldGrid,worldToCell}=await import("../src/engine/grid.ts");
 const {advanceUnitRoute}=await import("../src/engine/movement.ts");
 for(const [type,size] of [["keep",8],["tower-square",6],["tower-round",6]]){
  const grid=createWorldGrid(40);for(const tile of grid.tiles){tile.walkable=true;tile.elevation=0;}
  const b={id:type,kind:"building",structureType:type,team:"player",health:100,x:500,y:500,footprintWidth:size,footprintHeight:size,footprintCol:20-size/2,footprintRow:20-size/2};
  for(let y=b.footprintRow;y<b.footprintRow+size;y++)for(let x=b.footprintCol;x<b.footprintCol+size;x++)grid.tiles[y*grid.columns+x].walkable=false;
  const p=buildingPlatform(b),units=Array.from({length:400},(_,i)=>({id:"u"+i,kind:"unit",unitClass:"archers",team:"player",health:100,moveSpeed:100,x:p.approach.x,y:p.approach.y+25}));
  const es=[b,...units],goal=p.cells[0];
  assert.equal(issuePlatformOrder(grid,es,units,b,goal),400);
  assert.ok(units.every(u=>u.platformTravel.phase==="gate"&&!u.platformTravel.waitingPoint));
  for(let i=0;i<100&&units.some(u=>u.platformTravel);i++){for(const u of units)if(!u.platformId)advanceUnitRoute(grid,u,10);advancePlatforms(grid,es,.1);}
  assert.ok(units.every(u=>u.platformId===p.id&&!u.platformTravel),type);
  const counts=new Map();for(const u of units){const c=worldToCell(grid,u),k=c.col+":"+c.row;counts.set(k,(counts.get(k)??0)+1);}
  assert.equal(counts.size,p.cells.length,type);assert.ok(Math.max(...counts.values())-Math.min(...counts.values())<=1,type);
  assert.equal(issuePlatformOrder(grid,es,units,b,p.cells.at(-1)),400);
  for(let i=0;i<100&&units.some(u=>u.platformTravel);i++)advancePlatforms(grid,es,.1);
  assert.ok(units.every(u=>u.platformId===p.id&&!u.platformTravel),type);
 }
});

test("shared session accepts 400 selected units, enters keep and spreads them over the roof",()=>{
 const s0=fresh(),cp=s0.checkpoint(),keep=cp.entities.find(e=>e.side===0&&e.type==="keep"),p=buildingPlatform(keep),template=cp.entities.find(e=>e.side===0&&e.type==="archers");
 const ids=[];
 for(let i=0;i<400;i++){const id="e"+(++cp.serial);ids.push(id);cp.entities.push({...structuredClone(template),id,x:p.approach.x,y:p.approach.y,stance:"stand-ground"});}
 const s=restoreGameSession(cp,0),goal=p.cells[0];
 s.command(0,{type:"garrison",ids,building:keep.id,point:goal});
 for(let i=1;i<=55;i++)s.advance(i*100,["a","b"]);
 const after=s.checkpoint().entities.filter(u=>ids.includes(u.id));
 assert.equal(after.length,400);assert.ok(after.every(u=>u.platformId===p.id&&!u.platformTravel));
 const counts=new Map();for(const u of after){const k=Math.floor(u.x/25)+":"+Math.floor(u.y/25);counts.set(k,(counts.get(k)??0)+1);}
 assert.equal(counts.size,p.cells.length);assert.ok(Math.max(...counts.values())-Math.min(...counts.values())<=1);
 assert.deepEqual(restoreGameSession(s.checkpoint(),5500).snapshot(0),s.snapshot(0));
});
