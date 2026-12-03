import test from "node:test";
import assert from "node:assert/strict";
import {keepGeometry,cameraBuildingSurfaces,projectSpatialPoint} from "../src/engine/building-geometry.ts";
import {ARCHITECTURAL_TYPES,architecturalGeometry} from "../src/engine/building-models.ts";
import {rotateMapVector,createWorldGrid} from "../src/engine/grid.ts";
import {depthSortKey,barrierKey} from "../src/engine/depth-order.ts";
import {pickArchitecturalSurface} from "../src/engine/selection.ts";
const models=[["keep",keepGeometry()],...ARCHITECTURAL_TYPES.map(id=>[id,architecturalGeometry(id,4,4)])];
test("every architectural model has cached finite views at all four rotations and a stable flat view",()=>{
 for(const [id,m] of models){
  const flat=cameraBuildingSurfaces(m,true,0);
  assert.ok(flat.length,id);
  for(let q=0;q<4;q++){
   const view=cameraBuildingSurfaces(m,false,q);
   assert.ok(view.length,id);assert.equal(view,cameraBuildingSurfaces(m,false,q+4));
   assert.ok(view.every(s=>s.vertices.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z))),id);
   for(const s of view)if(s.normal){const n=rotateMapVector(s.normal.x,s.normal.y,q);assert.ok(n.x+n.y>0,id);}
   assert.equal(cameraBuildingSurfaces(m,true,q),flat);assert.ok(flat.every(s=>s.topDown&&!s.foreground),id);
  }
 }
});
test("keep has textured facades on all four sides but its actual door never moves",()=>{
 const m=keepGeometry(),door=m.surfaces.find(s=>s.kind==="door"),entry=structuredClone(m.platforms[0].entrance);
 assert.equal(door.vertices[0].y,m.depth/2);
 for(let q=0;q<4;q++){
  const view=cameraBuildingSurfaces(m,false,q),walls=view.filter(s=>s.kind==="wall");
  assert.equal(walls.length,2);
  assert.ok(walls.every(s=>view.some(d=>d.kind==="detail"&&d.normal&&d.normal.x===s.normal.x&&d.normal.y===s.normal.y)));
  assert.equal(view.some(s=>s.kind==="door"),q===0||q===3);
  assert.deepEqual(m.platforms[0].entrance,entry);
  const front=view.filter(s=>s.foreground);assert.ok(front.length);
  assert.ok(front.every(s=>{const a=rotateMapVector(s.parapetAnchor.x/m.width,s.parapetAnchor.y/m.depth,q);return a.x+a.y>0;}));
 }
});
test("round towers expose different physical wall segments as the camera rotates",()=>{
 const m=architecturalGeometry("tower-round",6,6),ids=[];
 for(let q=0;q<4;q++){const walls=cameraBuildingSurfaces(m,false,q).filter(s=>s.kind==="wall");assert.ok(walls.length>=5);ids.push(JSON.stringify(walls.map(s=>s.vertices)));}
 assert.equal(new Set(ids).size,4);
});
test("closed gate shows its door from both ends, open gate shows no closed panel",()=>{
 for(let q=0;q<4;q++){const closed=cameraBuildingSurfaces(architecturalGeometry("gate-small",1,1,false),false,q);assert.equal(closed.filter(s=>s.kind==="door").length,1);assert.equal(cameraBuildingSurfaces(architecturalGeometry("gate-small",1,1,true),false,q).filter(s=>s.kind==="door").length,0);}
});
test("rotated depth ordering leaves troops behind the volume and roof occupants above the body",()=>{
 for(let q=0;q<4;q++){
  const b={id:"tower",x:400,y:400,z:0,height:108,width:150,depth:150,barrier:"body"};
  const near=rotateMapVector(90,90,-q),far=rotateMapVector(-90,-90,-q),k=barrierKey(b,q);
  assert.ok(depthSortKey({x:b.x+far.x,y:b.y+far.y},[b],false,q)<k);
  assert.ok(depthSortKey({x:b.x+near.x,y:b.y+near.y},[b],false,q)>k+.25);
  assert.equal(depthSortKey({x:b.x,y:b.y,z:108,platformZ:108,platformId:"tower:roof"},[b],false,q),k+.125);
 }
});
test("ordinary economic buildings are picked on the visible roof in every orientation",()=>{
 const grid=createWorldGrid(32);for(const t of grid.tiles)t.elevation=0;
 const e={id:"house",kind:"building",team:"player",health:100,structureType:"hovel",footprintWidth:4,footprintHeight:4,x:400,y:400};
 const m=architecturalGeometry("hovel",4,4);
 for(let q=0;q<4;q++){const camera={position:{x:400,y:300},pivot:e,zoom:1,quarter:q};const point=projectSpatialPoint({x:e.x,y:e.y,z:m.height},camera);assert.equal(pickArchitecturalSurface([e],grid,camera,point)?.id,e.id);}
});
