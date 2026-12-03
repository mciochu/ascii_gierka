import test from "node:test";
import assert from "node:assert/strict";
import {createWorldGrid,tileAt,worldToCell,worldPositionForCell} from "../src/engine/grid.ts";
import {walkableSegment,planMovementRoute,routeToExact,installRoute,advanceUnitRoute,formationDestinations,enqueueMovementOrder,tickMovementOrder,repairInvalidPosition,MovementCrowd} from "../src/engine/movement.ts";
import {CombatSpatialIndex} from "../src/engine/unit-ai.ts";
const point=(x,y)=>({x,y});
const flat=(n=32)=>{const g=createWorldGrid(n);for(const t of g.tiles){t.walkable=true;t.terrain="sand";t.elevation=0;}return g;};
const center=(g,x,y)=>worldPositionForCell(g,x,y);
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<.001;
const unit=(id,p)=>({id,...p,health:100,movementQueue:[]});
function run(g,u,max=600,step=12){for(let i=0;i<max&&u.movementOrders?.length;i++)tickMovementOrder(g,u,step,.1,()=>true);return !u.movementOrders?.length;}

test("height transitions cover every logical coordinate without holes, including actual hill/forest",()=>{
 const g=createWorldGrid(200);
 for(let y=0;y<g.rows;y++)for(let x=0;x<g.columns;x++){
   const t=tileAt(g,x,y);
   for(const dy of [.01,12.5,24.99])assert.equal(worldToCell(g,{x:x*25+12.5,y:y*25+dy}),t);
 }
 const h=flat();
 for(let y=0;y<h.rows;y++)for(let x=0;x<h.columns;x++)tileAt(h,x,y).elevation=(x+y)%4;
 const u=unit("hill",center(h,2,2)), goal=center(h,28,29);
 enqueueMovementOrder(u,goal,false);assert.ok(run(h,u));assert.ok(near(u,goal));
});
test("exact supercover refuses diagonal corner cutting and tiny crossings",()=>{
 const g=flat();
 tileAt(g,5,4).walkable=false;
 assert.equal(walkableSegment(g,point(124.999,124.999),point(150,150)),false);
 assert.equal(walkableSegment(g,point(124.999,124.9),point(150,125.01)),false);
 const start=point(124.8,124.8),goal=center(g,7,5),r=routeToExact(g,start,goal);
 assert.ok(r?.length);let from=start;
 for(const p of r){assert.ok(walkableSegment(g,from,p));from=p;}
});
test("single unit reaches exact clicked coordinates, including same-cell orders and map edges",()=>{
 const g=flat(),u=unit("u",point(101,101));
 const slots=formationDestinations(g,[u],point(107,109));assert.deepEqual(slots[0].point,point(107,109));
 enqueueMovementOrder(u,slots[0].point,false);assert.ok(run(g,u));assert.ok(near(u,point(107,109)));
 enqueueMovementOrder(u,point(799,799),false);assert.ok(run(g,u));assert.ok(near(u,point(799,799)));
});
test("closed gate preserves order, opens and resumes without reissuing commands",()=>{
 const g=flat();
 for(let row=0;row<32;row++)tileAt(g,16,row).walkable=false;
 const u=unit("gate",center(g,8,16)),goal=center(g,24,16);
 enqueueMovementOrder(u,goal,false);
 assert.equal(run(g,u,25),false);assert.equal(u.movementOrders.length,1);
 tileAt(g,16,16).walkable=true;
 assert.ok(run(g,u,300));assert.ok(near(u,goal));
});
test("new wall across an active route causes replanning and preserves shift queue",()=>{
 const g=flat(),u=unit("wall",center(g,4,10)),first=center(g,26,10),last=center(g,26,26);
 enqueueMovementOrder(u,first,false);enqueueMovementOrder(u,last,true);
 tickMovementOrder(g,u,25,.1,()=>true);
 for(let y=5;y<20;y++)tileAt(g,15,y).walkable=false;
 assert.ok(run(g,u,400));assert.ok(near(u,last));
});
test("occupied destination resolves to legal perimeter instead of blocked click",()=>{
 const g=flat(),u=unit("building",center(g,5,5)),target=center(g,15,15);
 for(let y=13;y<=17;y++)for(let x=13;x<=17;x++)tileAt(g,x,y).walkable=false;
 const r=planMovementRoute(g,u,target);assert.ok(r?.length);installRoute(u,r);
 for(let i=0;i<100&&u.moveTarget;i++)assert.notEqual(advanceUnitRoute(g,u,15),"blocked");
 assert.equal(u.moveTarget,undefined);assert.ok(worldToCell(g,u).walkable);assert.ok(!near(u,target));
});
test("invalid legacy spawn is repaired into a free unique cell",()=>{
 const g=flat(),occupied=new Set();
 for(let y=7;y<=11;y++)for(let x=7;x<=11;x++)tileAt(g,x,y).walkable=false;
 for(let i=0;i<20;i++){const u=unit("u"+i,center(g,9,9));assert.ok(repairInvalidPosition(g,u,occupied));assert.ok(worldToCell(g,u).walkable);}
 assert.equal(occupied.size,20);
});
test("100 individually commanded soldiers navigate one-cell gate and reach distinct formation slots",()=>{
 const g=flat(64);
 for(let y=0;y<64;y++)if(y!==32)tileAt(g,32,y).walkable=false;
 const army=Array.from({length:100},(_,i)=>unit("u"+i,center(g,6+i%10,27+Math.floor(i/10))));
 const slots=formationDestinations(g,army,center(g,48,32));
 assert.equal(slots.length,100);
 assert.equal(new Set(slots.map(({point:p})=>worldToCell(g,p).col+":"+worldToCell(g,p).row)).size,100);
 for(const {unit,point} of slots)enqueueMovementOrder(unit,point,false);
 let ticks=0;
 for(;ticks<600&&army.some(u=>u.movementOrders?.length);ticks++){
   const crowd=new MovementCrowd(army);let budget=4;
   for(let j=0;j<army.length;j++){
     const u=army[(ticks*4+j)%army.length],before={x:u.x,y:u.y};
     tickMovementOrder(g,u,12,.1,()=>budget-->0);crowd.separate(g,u,before);
     assert.ok(worldToCell(g,u)?.walkable);
   }
 }
 assert.ok(army.every(u=>!u.movementOrders?.length),army.filter(u=>u.movementOrders?.length).length+" stuck");
 for(const {unit,point} of slots)assert.ok(near(unit,point));
 console.log("100-unit gate scenario ticks:",ticks);
});
test("deterministic real-map stress: 120 routes through natural terrain all arrive",()=>{
 const g=createWorldGrid(200);
 let seed=217;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let i=0;i<120;i++){
   const a=tileAt(g,Math.floor(rand()*100),Math.floor(rand()*80)),b=tileAt(g,Math.floor(rand()*100),Math.floor(rand()*80));
   if(!a?.walkable||!b?.walkable){i--;continue;}
   const u=unit("u"+i,center(g,a.col,a.row)),goal=center(g,b.col,b.row);
   enqueueMovementOrder(u,goal,false);assert.ok(run(g,u,800,18),"route "+i);
   assert.ok(near(u,goal),"destination "+i);
 }
});
test("unreachable combat target can be skipped while another enemy is nearby",()=>{
 const g=flat(),u={...unit("u",point(100,100)),kind:"unit",team:"player",attackRange:26,unitClass:"pikemen"};
 const a={...u,id:"a",team:"enemy",x:130},b={...u,id:"b",team:"enemy",x:155};
 assert.equal(new CombatSpatialIndex([a,b]).nearest(g,u,u,"a")?.id,"b");
});
test("loading resets and repopulates the existing shared renderer and entity array", async()=>{
 const {readFileSync}=await import("node:fs");const source=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8"),renderer=readFileSync(new URL("../src/rendering/session-world.ts",import.meta.url),"utf8");
 assert.match(source,/replicatedWorld!\.reset\(snapshot.scenario/);assert.match(source,/applySessionSnapshot\(snapshot\)/);
 assert.match(renderer,/this.world.entities.splice\(0\)/);assert.match(renderer,/this.world.entities.splice\(0,this.world.entities.length,\.\.\.this.views.values\(\)\)/);
 assert.match(renderer,/this.world.updateEntityVisualElevation\(e\)/);
 });

test("group formations occupy exact consecutive map cells in a compact square",()=>{
 const g=flat(64);
 for(const n of [2,3,4,5,9,16,25,100,500]){
  const army=Array.from({length:n},(_,i)=>unit("u"+i,center(g,3+i%20,3+Math.floor(i/20))));
  const slots=formationDestinations(g,army,point(801,803));
  assert.equal(slots.length,n);
  const cells=slots.map(({point:p})=>worldToCell(g,p));
  assert.equal(new Set(cells.map(c=>c.col+":"+c.row)).size,n);
  assert.ok(slots.every(({point:p})=>p.x%25===12.5&&p.y%25===12.5));
  assert.equal(Math.max(...cells.map(c=>c.col))-Math.min(...cells.map(c=>c.col))+1,Math.ceil(Math.sqrt(n)));
  assert.equal(Math.max(...cells.map(c=>c.row))-Math.min(...cells.map(c=>c.row))+1,Math.ceil(n/Math.ceil(Math.sqrt(n))));
  assert.deepEqual(formationDestinations(g,[...army].reverse(),point(801,803)).map(s=>[s.unit.id,s.point]),slots.map(s=>[s.unit.id,s.point]));
 }
});
test("formation shifts in bounds at map edges and expands around blocked terrain",()=>{
 const g=flat(32),army=Array.from({length:25},(_,i)=>unit("u"+i,center(g,15,15)));
 let slots=formationDestinations(g,army,point(1,1));
 assert.equal(new Set(slots.map(s=>s.point.x+":"+s.point.y)).size,25);
 assert.ok(slots.every(s=>worldToCell(g,s.point).col<5&&worldToCell(g,s.point).row<5));
 for(let y=0;y<5;y++)for(let x=0;x<5;x++)tileAt(g,x,y).walkable=false;
 slots=formationDestinations(g,army,point(1,1));
 assert.equal(new Set(slots.map(s=>s.point.x+":"+s.point.y)).size,25);assert.ok(slots.every(s=>worldToCell(g,s.point).walkable));
});
test("insufficient walkable space uses every cell before sharing overflow",()=>{
 const g=flat(4);for(const t of g.tiles)t.walkable=false;tileAt(g,1,1).walkable=true;tileAt(g,2,1).walkable=true;
 const army=Array.from({length:8},(_,i)=>unit("u"+i,center(g,1,1)));
 const slots=formationDestinations(g,army,center(g,1,1));
 assert.equal(slots.length,8);assert.equal(new Set(slots.map(s=>s.point.x+":"+s.point.y)).size,2);assert.ok(slots.every(s=>worldToCell(g,s.point).walkable));
});

test("formations do not scatter slots across a sealed wall",()=>{
 const g=flat(32);for(let y=0;y<32;y++)tileAt(g,16,y).walkable=false;
 const army=Array.from({length:100},(_,i)=>unit("u"+i,center(g,20,16)));
 const slots=formationDestinations(g,army,center(g,17,16));
 assert.equal(new Set(slots.map(s=>s.point.x+":"+s.point.y)).size,100);
 assert.ok(slots.every(s=>worldToCell(g,s.point).col>16));
});

test("400 soldiers start together on clear ground without consuming A* quota and reach a 20x20 square",()=>{
 const g=flat(64),army=Array.from({length:400},(_,i)=>unit("u"+i,center(g,10+i%20,10+Math.floor(i/20))));
 const slots=formationDestinations(g,army,center(g,40,40));for(const {unit,point} of slots)enqueueMovementOrder(unit,point,false);
 let calls=0;for(const u of army){const before={...u};tickMovementOrder(g,u,10,.1,()=>{calls++;return false;});assert.ok(!near(u,before));}
 assert.equal(calls,0);
 for(let i=0;i<200&&army.some(u=>u.movementOrders?.length);i++)for(const u of army)tickMovementOrder(g,u,10,.1,()=>false);
 assert.ok(army.every(u=>!u.movementOrders?.length));
 assert.equal(new Set(army.map(u=>u.x+":"+u.y)).size,400);
 assert.equal(new Set(army.map(u=>u.x)).size,20);assert.equal(new Set(army.map(u=>u.y)).size,20);
 for(const {unit,point} of slots)assert.ok(near(unit,point));
});
