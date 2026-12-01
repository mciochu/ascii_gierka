import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { worldToViewport,viewportToWorld,viewportToWorldOnTerrain,createWorldGrid } from "../src/engine/grid.ts";
import {createMinimapTransform,minimapToWorld,worldToMinimap,minimapCameraRect} from "../src/engine/minimap.ts";
import {unitScreenCenter,buildingScreenOutline,unitsInsideScreenRect} from "../src/engine/selection.ts";
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
test("true top down projection preserves square cells and has no rotation or lift",()=>{
 const g=createWorldGrid(200),p={x:1200,y:1450};
 for(const zoom of [.2,1,2]){
  const camera={position:{x:400,y:300},pivot:{x:1300,y:900},zoom,flat:true};
  const a=worldToViewport(p,camera),b=worldToViewport({x:p.x+25,y:p.y},camera),c=worldToViewport({x:p.x,y:p.y+25},camera);
  near(b.x-a.x,25*zoom);near(b.y,a.y);near(c.x,a.x);near(c.y-a.y,25*zoom);
  const inverse=viewportToWorldOnTerrain(a,camera,g);near(inverse.x,p.x);near(inverse.y,p.y);
  assert.deepEqual(unitScreenCenter(p,g,camera,true),a);
  const unit={...p,id:"unit",kind:"unit",team:"player",health:100};
  assert.equal(unitsInsideScreenRect([unit],g,camera,true,{x:a.x-1,y:a.y-1},{x:a.x+1,y:a.y+1}).length,1);
 }
});
test("projection changes and viewport resizing preserve world center and zoom",()=>{
 const focus={x:3456.7,y:1234.5};
 for(const flat of [false,true])for(const zoom of [.2,1,2])for(const [width,height] of [[1366,450],[1366,768],[390,844]]){
  const camera={position:{x:0,y:0},pivot:{x:1300,y:900},zoom,flat};
  const offset=worldToViewport(focus,camera);
  camera.position={x:width/2-offset.x,y:height/2-offset.y};
  const actual=viewportToWorld({x:width/2,y:height/2},camera);
  near(actual.x,focus.x);near(actual.y,focus.y);
 }
});
test("2D minimap is square and preserves the exact viewport rectangle",()=>{
 const t=createMinimapTransform({columns:200,rows:200,tileWidth:25,tileHeight:25},240,160,4,true);
 const a=worldToMinimap({x:0,y:0},t),b=worldToMinimap({x:5000,y:5000},t);
 near(b.x-a.x,b.y-a.y);
 const camera={position:{x:300,y:200},pivot:{x:1300,y:900},zoom:.8,flat:true};
 const rect=minimapCameraRect(t,camera,1366,768);
 near(rect.width/rect.height,1366/768);
 const p=minimapToWorld(worldToMinimap({x:1234,y:2345},t),t);
 near(p.x,1234);near(p.y,2345);
});
test("2D building selection is an axis-aligned footprint",()=>{
 const grid=createWorldGrid(200),camera={position:{x:0,y:0},pivot:{x:0,y:0},zoom:1,flat:true};
 const p=buildingScreenOutline({x:100,y:100,footprintCol:4,footprintRow:4,footprintWidth:2,footprintHeight:3},grid,camera);
 near(p[0].y,p[1].y);near(p[0].x,p[3].x);near(p[1].x-p[0].x,49);
});
test("HUD hides all chrome and resizes drawing buffer without CSS stretch",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const main=read("src/main.ts"),css=read("src/interface.css");
 for(const name of ["topbar","map-toolbar","map-statusbar","bottom-hud","mobile-dock","map-coordinates","map-compass","map-hint"])assert.ok(css.includes("#app.hud-hidden ."+name));
 assert.match(main,/app.renderer.resize\(width,height\)/);
 assert.match(main,/new ResizeObserver\(resizeGameViewport\)/);
 assert.match(main,/flatProjection\)\{worldRoot.rotation=0;worldRoot.skew.set\(0,0\);worldRoot.scale.set\(zoom\)/);
});
