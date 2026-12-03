import test from "node:test";
import assert from "node:assert/strict";
import {Container} from "pixi.js";
import {ARCHITECTURAL_TYPES,architecturalGeometry,crenellationVisualVariant} from "../src/engine/building-models.ts";
import {drawVectorGeometry,setVectorKeepProjection,replaceVectorGeometry} from "../src/engine/vector-keep.ts";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";

test("every physical construction has an architectural model; keep stays independent",()=>{
 for(const item of BUILD_CATEGORIES.flatMap(c=>c.items)){
  assert.ok(architecturalGeometry(item.id,4,4),item.id);
 }
 assert.equal(architecturalGeometry("keep",8,8),undefined);
});
test("all architecture stays inside the actual footprint in world XY, including legacy modules",()=>{
 for(const type of ARCHITECTURAL_TYPES)for(const [w,h] of [[1,1],[2,2],[4,3],[5,5]]){
  const m=architecturalGeometry(type,w,h);assert.ok(m.surfaces.length>1,type);
  assert.equal(m.platforms.length,["watchtower","towers","tower-defense","tower-square","tower-round","wall-high","wall-low","gate-small","gate-large"].includes(type)?1:0);assert.equal(m,architecturalGeometry(type,w,h));
  for(const s of m.surfaces)for(const v of s.vertices){
   assert.ok(Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z),type);
   assert.ok(Math.abs(v.x)<=m.width/2+1e-6&&Math.abs(v.y)<=m.depth/2+1e-6,type+" footprint");
   assert.ok(v.z>=0,type+" height");
  }
 }
});
test("representative production and tower silhouettes are distinct",()=>{
 const keys=["mill","bakery","quarry","granary","tower-round","tower-square","hovel","market","blacksmith","armourer","tanner","bowyer"];
 const hashes=keys.map(k=>JSON.stringify(architecturalGeometry(k,4,4).surfaces));
 assert.equal(new Set(hashes).size,keys.length);
});
test("plain walls stay clean and freestanding crenellations have a solid body with raised merlons",()=>{
 const plain=architecturalGeometry("wall-high",1,1);
 const crenellations=architecturalGeometry("crenellations",1,1);
 assert.ok(crenellations.surfaces.length>plain.surfaces.length);
 assert.ok(crenellations.surfaces.some(s=>s.vertices.some(v=>v.z>plain.height)));
 assert.ok(plain.surfaces.every(s=>s.vertices.every(v=>v.z<=plain.height)));
 assert.equal(plain,architecturalGeometry("wall-high",1,1,false,false));
 assert.notEqual(plain,crenellations);
 assert.ok(crenellations.height>plain.height);
});
test("blanki use even stone merlons and adapt to the connected wall direction",()=>{
 const base=architecturalGeometry("wall-high",1,1);
 const variants=Array.from({length:8},(_,i)=>architecturalGeometry("crenellations",1,1,false,false,i));
 for(const model of variants){
  const raisedRoofs=model.surfaces.filter(s=>s.kind==="roof"&&Math.max(...s.vertices.map(v=>v.z))>base.height+1e-6);
  assert.ok(model.surfaces.some(s=>s.kind==="roof"&&s.vertices.every(v=>v.z===base.height)));
  assert.equal(raisedRoofs.length,1);
  assert.equal(raisedRoofs[0].vertices[0].z,model.height);
 }
 assert.deepEqual(variants[2].surfaces,variants[3].surfaces);
 assert.notDeepEqual(variants[2].surfaces,variants[4].surfaces);
 const none=new Set(),horizontal=new Set(["2,3","3,3"]),vertical=new Set(["3,2"]),corner=new Set(["2,3","3,2"]);
 assert.equal(crenellationVisualVariant(3,3,none),0);
 assert.equal(crenellationVisualVariant(3,3,horizontal),2);
 assert.equal(crenellationVisualVariant(3,3,vertical),4);
 assert.equal(crenellationVisualVariant(3,3,corner),6);
 assert.equal(crenellationVisualVariant(4,3,horizontal),3);
});
test("ordinary architecture switches projection; gate changes without recreating a container",()=>{
 const root=new Container(),m=architecturalGeometry("gate-large",1,1),art=drawVectorGeometry(root,m);
 const isoMinY=art.getLocalBounds().minY;setVectorKeepProjection(root,true);
 const flat=art.getLocalBounds();assert.ok(flat.minX>=-13&&flat.maxX<=13&&flat.minY>=-13&&flat.maxY<=13);
 assert.ok(isoMinY<flat.minY);
 replaceVectorGeometry(root,architecturalGeometry("gate-large",1,1,true));
 assert.equal(root.children.length,1);setVectorKeepProjection(root,false);root.destroy({children:true});
});
