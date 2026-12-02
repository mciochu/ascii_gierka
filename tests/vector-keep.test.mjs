import test from "node:test";
import assert from "node:assert/strict";
import {Container,Graphics} from "pixi.js";
import {drawVectorKeep} from "../src/engine/vector-keep.ts";
import {buildingFootprintForId} from "../src/engine/placement.ts";
import {TILE_WIDTH,TILE_HEIGHT} from "../src/engine/grid.ts";

test("vector donjon for both factions fits entirely inside the canonical footprint",()=>{
 const fp=buildingFootprintForId("keep");
 for(const enemy of [false,true]){
  const root=new Container(),art=drawVectorKeep(root,enemy),b=art.getLocalBounds();
  assert.ok(art instanceof Graphics);
  assert.equal(root.children.length,1);
  assert.equal(art.eventMode,"none");
  assert.ok(b.minX>=-fp.width*TILE_WIDTH/2+1.5 && b.maxX<=fp.width*TILE_WIDTH/2-1.5,JSON.stringify(b));
  assert.ok(b.minY>=-fp.height*TILE_HEIGHT/2+1.5 && b.maxY<=fp.height*TILE_HEIGHT/2-1.5,JSON.stringify(b));
  assert.ok(b.width>80&&b.height>80);
  root.destroy({children:true});
 }
});
