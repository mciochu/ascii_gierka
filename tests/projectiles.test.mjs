import test from "node:test";
import assert from "node:assert/strict";
import { advanceProjectile, projectileDuration, projectilePointAt } from "../src/engine/projectiles.ts";

test("pocisk przemieszcza się po prostej i kończy lot dokładnie na celu", () => {
  const start = { x: 10, y: 20 };
  const target = { x: 110, y: 70 };
  assert.deepEqual(projectilePointAt(start, target, 0), start);
  assert.deepEqual(projectilePointAt(start, target, 0.5), { x: 60, y: 45 });
  assert.deepEqual(projectilePointAt(start, target, 1), target);
});

test("czas lotu skaluje się z dystansem i zachowuje minimalną/maksymalną wartość", () => {
  assert.equal(projectileDuration(0, 600), 0.12);
  assert.equal(projectileDuration(600, 600), 1);
  assert.equal(projectileDuration(6000, 600), 1.2);
});

test("postęp lotu uwzględnia delta czasu i zatrzymuje się na 100 procent", () => {
  const flight = { elapsed: 0, duration: 0.5 };
  assert.equal(advanceProjectile(flight, 0.1), 0.2);
  assert.equal(advanceProjectile(flight, 0.15), 0.5);
  assert.equal(advanceProjectile(flight, 2), 1);
  assert.equal(flight.elapsed, 0.5);
});

test("ujemny lub błędny krok czasu nie cofa ani nie psuje pocisku", () => {
  const flight = { elapsed: 0.2, duration: 0.4 };
  assert.equal(advanceProjectile(flight, -10), 0.5);
  assert.equal(advanceProjectile(flight, Number.NaN), 0.5);
});

import {projectileKind,projectileLaunchPoint,projectileImpactPoint,projectileArc,ballisticPointAt,projectileVisualBasis,projectileSample} from "../src/engine/projectiles.ts";
import {createWorldGrid,worldToCell,worldToViewport} from "../src/engine/grid.ts";
import {RANGED_CLASSES,canStrike} from "../src/engine/unit-ai.ts";
import {createBattleProjectile} from "../src/engine/battle.ts";
test("all eight ranged classes use spatial arcs, exact endpoints and matching camera tangents",()=>{
 const grid=createWorldGrid(32);for(const t of grid.tiles)t.elevation=0;
 const target={id:"target",kind:"unit",x:450,y:200,heightZ:75};
 for(const unitClass of RANGED_CLASSES){
  const u={id:"u",kind:"unit",unitClass,x:150,y:200,heightZ:100,team:"player"};
  const shot=createBattleProjectile(u,target,10,[u,target],grid),start=projectileLaunchPoint(grid,u),end=projectileImpactPoint(grid,start,target),arc=projectileArc(projectileKind(unitClass),start,end);
  assert.equal(shot.spatial,true);assert.equal(shot.start.z,start.z);
  const a=projectileSample(grid,shot,target,0),m=projectileSample(grid,shot,target,.5),b=projectileSample(grid,shot,target,1);
  assert.equal(a.z,start.z);assert.equal(b.z,end.z);assert.equal(b.x,end.x);assert.ok(m.z>(a.z+b.z)/2);assert.ok(a.vz>0&&b.vz<0);
  assert.ok(arc>0);
  for(const progress of [0,.5,1])for(const quarter of [0,1,2,3])for(const flat of [false,true]){
   const v=projectileSample(grid,shot,target,progress),basis=projectileVisualBasis(v,flat,quarter),camera={position:{x:0,y:0},pivot:{x:0,y:0},zoom:1,flat,quarter};
   const s=worldToViewport(v,camera),projected=worldToViewport(basis,camera);
   assert.ok(Math.abs(projected.x-s.x)<1e-8&&Math.abs(projected.y-(s.y-(flat?0:v.z)))<1e-8);
   const dir=worldToViewport({x:basis.a,y:basis.b},camera);
   const tangent=worldToViewport({x:v.vx,y:v.vy},camera);if(!flat)tangent.y-=v.vz;
   assert.ok(Math.abs(dir.x*tangent.y-dir.y*tangent.x)<1e-7);
   assert.ok(dir.x*tangent.x+dir.y*tangent.y>0);
  }
 }
});
test("arrow clearance uses the same arc as rendering; taller obstruction blocks shot",()=>{
 const g=createWorldGrid(32);for(const t of g.tiles)t.elevation=0;
 const u={id:"u",kind:"unit",team:"player",unitClass:"archers",x:112.5,y:112.5,health:100,attackRange:500},target={id:"t",kind:"unit",team:"enemy",x:412.5,y:112.5,health:100};
 const wall=worldToCell(g,{x:262.5,y:112.5});wall.structureId="wall";wall.structureHeight=30;
 assert.equal(canStrike(g,u,target),true);wall.structureHeight=200;assert.equal(canStrike(g,u,target),false);
});
test("absolute projectile height does not jump when passing elevated terrain; old saves still sample",()=>{
 const g=createWorldGrid(32);for(const t of g.tiles)t.elevation=0;
 const target={kind:"unit",x:400,y:200,heightZ:75},flight={start:{x:100,y:200,z:90},kind:"arrow",spatial:true,elapsed:.5,duration:1};
 const a=projectileSample(g,flight,target);worldToCell(g,a).elevation=10;
 assert.deepEqual(projectileSample(g,flight,target),a);
 assert.ok(Number.isFinite(projectileSample(g,{start:{x:100,y:200,z:0},elapsed:.5,duration:1},target).z));
});
test("crossbow bolts have flatter arcs than arrows; trebuchets loft highest",()=>{
 const start={x:0,y:0,z:16},end={x:300,y:0,z:10};
 assert.ok(projectileArc("bolt",start,end)<projectileArc("arrow",start,end));
 assert.ok(projectileArc("trebuchet-stone",start,end)>projectileArc("catapult-stone",start,end));
 assert.deepEqual(ballisticPointAt(start,end,40,1),{...end,vx:300,vy:0,vz:-166});
});

import {depthSortKey,barrierKey} from "../src/engine/depth-order.ts";
import {rotateMapVector} from "../src/engine/grid.ts";
test("flying arrows over a roof are visible but a low arrow behind the wall is obscured",()=>{
 const b={id:"tower",x:400,y:400,z:0,height:75,width:100,depth:100,barrier:"body"};
 for(let q=0;q<4;q++){
  const far=rotateMapVector(-60,-60,-q),k=barrierKey(b,q);
  const a={x:b.x+far.x,y:b.y+far.y,airborne:true};
  assert.ok(depthSortKey({...a,z:10},[b],false,q)<k);
  assert.ok(depthSortKey({...a,z:80},[b],false,q)>k);
 }
});
