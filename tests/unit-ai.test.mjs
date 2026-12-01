import test from "node:test";
import assert from "node:assert/strict";
import { createWorldGrid, tileAt, findGridPath } from "../src/engine/grid.ts";
import { wallLanding, CombatSpatialIndex, acquisitionRadius, pursuitRadius, automaticTargetValid, canStrike, isRangedUnit, canFight, approachRoute, smoothRoute, advanceUnitRoute, walkableSegment } from "../src/engine/unit-ai.ts";
const grid=()=>{const g=createWorldGrid(32);for(const t of g.tiles){t.terrain="sand";t.elevation=0;t.walkable=true;}return g;};
const soldier=(id,x,y,extra={})=>({id,x,y,kind:"unit",team:"player",health:100,attackRange:26,unitClass:"pikemen",...extra});
const enemy=(id,x,y,extra={})=>soldier(id,x,y,{team:"enemy",...extra});
test("all combat classes default to local awareness, no global aggressive pursuit",()=>{
  const g=grid(), u=soldier("u",100,100), distant=enemy("far",600,600);
  assert.equal(acquisitionRadius(g,u),150);
  assert.equal(acquisitionRadius(g,{...u,stance:"aggressive"}),200);
  assert.equal(pursuitRadius(g,u),200);
  assert.equal(new CombatSpatialIndex([u,distant]).nearest(g,u,u),undefined);
  assert.equal(canFight(soldier("civil",100,100,{unitClass:"villagers"})),false);
  assert.equal(canFight({...u,health:0}),false);
});
test("all ranged classes acquire exactly within firing range and never pursue",()=>{
  const g=grid();
  for(const unitClass of ["archers","crossbowmen","arab-archers","horse-archers","slingers","fire-throwers"]){
    const u=soldier(unitClass,100,100,{unitClass,attackRange:200,stance:"aggressive"});
    const near=enemy("near",300,100), far=enemy("far",301,100);
    assert.ok(isRangedUnit(u));
    assert.equal(new CombatSpatialIndex([far]).nearest(g,u,u),undefined);
    assert.equal(new CombatSpatialIndex([far,near]).nearest(g,u,u)?.id,"near");
    assert.equal(automaticTargetValid(g,u,far,u),false);
  }
});
test("melee drops escaping targets, acquires the next local enemy, respects hold",()=>{
  const g=grid(), home={x:100,y:100}, u=soldier("u",240,100);
  const far=enemy("far",330,100), near=enemy("near",260,100), dead=enemy("dead",245,100,{health:0});
  assert.equal(automaticTargetValid(g,u,far,home),false);
  assert.equal(new CombatSpatialIndex([far,near,dead]).nearest(g,u,home)?.id,"near");
  assert.equal(new CombatSpatialIndex([enemy("out",290,100)]).nearest(g,{...u,holdPosition:true},home),undefined);
});
test("neutral targets and moat plans never trigger attacks",()=>{
  const g=grid(),u=soldier("u",100,100);
  assert.equal(new CombatSpatialIndex([enemy("neutral",110,100,{team:"neutral"}),enemy("moat",110,100,{kind:"building",fortificationKind:"moat-plan"})]).nearest(g,u,u),undefined);
});
test("melee attacks the perimeter of occupied buildings and routes to free cells",()=>{
  const g=grid(), u=soldier("u",100,112.5), b=enemy("b",250,150,{kind:"building",footprintCol:8,footprintRow:4,footprintWidth:4,footprintHeight:4});
  for(let y=4;y<8;y++)for(let x=8;x<12;x++){const t=tileAt(g,x,y);t.walkable=false;t.structureId="b";}
  assert.ok(canStrike(g,{...u,x:187.5},b));
  const route=approachRoute(g,u,b,u);assert.ok(route?.length);
  assert.ok(canStrike(g,{...u,...route.at(-1)},b));
  assert.ok(route.every(p=>p.x<200));
});
test("melee cannot strike through unrelated wall",()=>{
  const g=grid(),u=soldier("u",112.5,112.5,{attackRange:80}),t=enemy("t",162.5,112.5);
  tileAt(g,5,4).walkable=false;
  assert.equal(canStrike(g,u,t),false);
});
test("movement uses distance budget continuously, without stopping at corners",()=>{
  const g=grid(),u={x:112.5,y:112.5,moveTarget:{x:117.5,y:112.5},movementQueue:[{x:117.5,y:132.5}]};
  assert.equal(advanceUnitRoute(g,u,10),"moving");assert.equal(u.x,117.5);assert.equal(u.y,117.5);
  assert.equal(advanceUnitRoute(g,u,15),"arrived");assert.equal(u.y,132.5);
});
test("route smoothing never crosses a blocked diagonal; newly blocked steps stop",()=>{
  const g=grid(),a={x:112.5,y:112.5},b={x:162.5,y:162.5};
  tileAt(g,5,4).walkable=false;tileAt(g,4,5).walkable=false;
  assert.equal(walkableSegment(g,a,b),false);
  const route=findGridPath(g,a,b);assert.ok(route);
  const smooth=smoothRoute(g,a,route);let previous=a;
  for(const p of smooth){assert.ok(walkableSegment(g,previous,p));previous=p;}
  const u={...a,moveTarget:b,movementQueue:[]};assert.equal(advanceUnitRoute(g,u,100),"blocked");
});
test("local path search is bounded and crowded attack positions receive a penalty",()=>{
  const g=grid(),u=soldier("u",100,112.5),t=enemy("t",200,112.5,{attackRange:26});
  assert.equal(findGridPath(g,u,{x:700,y:700},1),null);
  const first=approachRoute(g,u,t,u);assert.ok(first?.length);
  const p=first.at(-1), occupied=new Map([[Math.floor(p.x/25)+":"+Math.floor(p.y/25),10]]);
  const second=approachRoute(g,u,t,u,occupied);assert.ok(second?.length);assert.notDeepEqual(second.at(-1),p);
});

test("assassin detection and wall landings respect distance, blocked cells and unit class",()=>{
  const g=grid(), assassin=enemy("assassin",112.5,112.5,{unitClass:"assassins"});
  const archer=soldier("archer",212.5,112.5,{unitClass:"archers",attackRange:425});
  assert.equal(automaticTargetValid(g,archer,assassin,archer),false);
  archer.x=187.5;
  assert.equal(automaticTargetValid(g,archer,assassin,archer),true);
  const wall=soldier("wall",137.5,112.5,{kind:"building",fortificationKind:"wall-high"});
  assert.deepEqual(wallLanding(g,assassin,wall),{x:162.5,y:112.5});
  assert.equal(wallLanding(g,archer,wall),undefined);
  tileAt(g,6,4).walkable=false;
  assert.equal(wallLanding(g,assassin,wall),undefined);
});
