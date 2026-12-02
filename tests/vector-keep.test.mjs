import test from "node:test";
import assert from "node:assert/strict";
import {Container,Graphics} from "pixi.js";
import {drawVectorKeep,setVectorKeepProjection} from "../src/engine/vector-keep.ts";
import {buildingFootprintForId} from "../src/engine/placement.ts";
import {keepGeometry,projectSpatialPoint,spatialPointOnCameraPlane,KEEP_HEIGHT} from "../src/engine/building-geometry.ts";
import {worldToViewport} from "../src/engine/grid.ts";

test("keep foundation and roof coincide exactly with the real 8×8 footprint",()=>{
 const fp=buildingFootprintForId("keep");
 assert.deepEqual(fp,{width:8,height:8});
 const model=keepGeometry();
 assert.equal(model.width,200);assert.equal(model.depth,200);
 for(const kind of ["foundation","roof"]){
   const f=model.surfaces.find(s=>s.kind===kind);
   assert.deepEqual(f.vertices.map(({x,y})=>[x,y]),[[-100,-100],[100,-100],[100,100],[-100,100]]);
 }
 assert.equal(model.platforms[0].cells.length,36);
 assert.equal(keepGeometry(),model);
});
test("Z projects purely upward in dimetric mode and does not move top-down coordinates",()=>{
 const camera={position:{x:50,y:80},pivot:{x:0,y:0},zoom:1.75};
 const p={x:34,y:61,z:KEEP_HEIGHT};
 const ground=worldToViewport(p,camera),raised=projectSpatialPoint(p,camera);
 assert.equal(raised.x,ground.x);
 assert.equal(raised.y,ground.y-KEEP_HEIGHT*camera.zoom);
 const rendered=worldToViewport(spatialPointOnCameraPlane(p,"dimetric"),camera);
 assert.ok(Math.abs(rendered.x-raised.x)<1e-8&&Math.abs(rendered.y-raised.y)<1e-8);
 assert.deepEqual(projectSpatialPoint(p,{...camera,flat:true}),worldToViewport(p,{...camera,flat:true}));
});
test("both factions switch from raised geometry to exact top-down footprint and back",()=>{
 for(const enemy of [false,true]){
  const root=new Container(),art=drawVectorKeep(root,enemy),before=art.getLocalBounds();
  assert.ok(art instanceof Graphics);assert.equal(root.children.length,1);assert.equal(art.eventMode,"none");
  assert.ok(before.minX< -100&&before.minY< -100);
  setVectorKeepProjection(root,true);
  const flat=art.getLocalBounds();
  assert.ok(Math.abs(flat.minX+100)<1&&Math.abs(flat.maxX-100)<1&&Math.abs(flat.minY+100)<1&&Math.abs(flat.maxY-100)<1,JSON.stringify(flat));
  setVectorKeepProjection(root,false);
  assert.ok(Math.abs(art.getLocalBounds().minX-before.minX)<1e-8);
  root.destroy({children:true});
 }
});
test("legacy five-cell geometry retains its actual footprint",()=>{
 const model=keepGeometry(5,5);
 assert.equal(model.width,125);assert.equal(model.depth,125);
});
