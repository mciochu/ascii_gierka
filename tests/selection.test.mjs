import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorldGrid, worldToViewport, tileAt } from "../src/engine/grid.ts";
import { unitScreenCenter, selectionFootprint, buildingScreenOutline, unitSelectionRadii, unitsInsideScreenRect, pickVisibleUnit } from "../src/engine/selection.ts";
const camera={position:{x:500,y:300},pivot:{x:0,y:0},zoom:1};
const unit=(id,x,y,extra={})=>({id,x,y,kind:"unit",team:"player",health:100,...extra});
test("selection follows the rendered soldier on elevated terrain and flattened view",()=>{
 const grid=createWorldGrid(32),u=unit("a",112.5,112.5);
 tileAt(grid,4,4).elevation=3;
 for(const zoom of [.2,1,2]){
  const c={...camera,zoom},base=worldToViewport(u,c);
  const a=unitScreenCenter(u,grid,c,false),b=unitScreenCenter(u,grid,c,true);
  assert.equal(a.x,base.x);assert.ok(Math.abs(a.y-(base.y-14*zoom))<1e-8);
  assert.ok(Math.abs(b.y-(base.y-5*zoom))<1e-8);
  assert.equal(pickVisibleUnit([u],grid,c,false,a,10),u);
  assert.ok(unitSelectionRadii(zoom).rx>=4.5);
 }
});
test("building selection uses exact reserved footprint, not its logical centre or a fixed circle",()=>{
 const grid=createWorldGrid(32),b={...unit("keep",150,140),kind:"building",footprintCol:4,footprintRow:3,footprintWidth:5,footprintHeight:3};
 assert.deepEqual(selectionFootprint(b,grid),{left:100,top:75,right:225,bottom:150});
 const outline=buildingScreenOutline(b,grid,camera);
 assert.deepEqual(outline[0],worldToViewport({x:100.5,y:75.5},camera));
 assert.deepEqual(outline[2],worldToViewport({x:224.5,y:149.5},camera));
 assert.deepEqual(selectionFootprint({...b,footprintCol:undefined,footprintRow:undefined,footprintWidth:undefined,footprintHeight:undefined,gridCol:7,gridRow:9},grid),{left:175,top:225,right:200,bottom:250});
});
test("drag rectangle selects only living friendly soldiers visible in the rectangle",()=>{
 const grid=createWorldGrid(32),a=unit("a",112.5,112.5),b=unit("b",400,400),p=unitScreenCenter(a,grid,camera,false);
 const entities=[a,b,{...a,id:"enemy",team:"enemy"},{...a,id:"dead",health:0},{...a,id:"building",kind:"building"}];
 assert.deepEqual(unitsInsideScreenRect(entities,grid,camera,false,{x:p.x-1,y:p.y-1},{x:p.x+1,y:p.y+1}),[a]);
 assert.deepEqual(unitsInsideScreenRect(entities,grid,camera,false,{x:p.x+1,y:p.y+1},{x:p.x-1,y:p.y-1}),[a]);
});
test("selection overlay uses a single noninteractive canvas and skips unchanged scenes",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.match(read("index.html"),/<canvas id="selection-overlay" aria-hidden="true"/);
 assert.doesNotMatch(read("src/main.ts"),/selectionMarkers|char: entity.kind === "unit" \? "◎"/);
 assert.match(read("src/style.css"),/#selection-overlay\s*\{[^}]*pointer-events:none/);
 assert.match(read("src/ui/selection-overlay.ts"),/if\(key===this.key\)return/);
 assert.match(read("src/ui/selection-overlay.ts"),/if\(!this.selected.length\)/);
});

test("existing rooftop soldier can issue a new roof order, crown soldiers retain normal targeting",async()=>{
 const {canTargetPlatform}=await import("../src/engine/selection.ts");
 const keep={id:"keep",kind:"building",structureType:"keep",health:100,footprintWidth:8,footprintHeight:8,team:"player"};
 const archer={id:"archer",kind:"unit",unitClass:"archers",team:"player",health:100,garrisonId:"keep",platformId:"keep:roof"};
 assert.equal(canTargetPlatform([archer],keep),true);
 assert.equal(canTargetPlatform([{...archer,unitClass:"dogs"}],keep),false);
 const tower={...keep,id:"tower",structureType:"tower-square",footprintWidth:6,footprintHeight:6};
 assert.equal(canTargetPlatform([{...archer,garrisonId:"tower",platformId:undefined}],tower),false);
 assert.equal(canTargetPlatform([{...archer,garrisonId:undefined,platformId:undefined}],tower),true);
});
test("garrison hit center uses rendered tower deck elevation and clears on ground",()=>{
 const grid=createWorldGrid(32),u={x:112.5,y:112.5,garrisonId:"tower",visualGarrisonHeight:108};
 const a=unitScreenCenter(u,grid,camera,false),b=unitScreenCenter({...u,visualGarrisonHeight:22},grid,camera,false);
 assert.equal(b.y-a.y,86*camera.zoom);
 assert.deepEqual(unitScreenCenter(u,grid,{...camera,flat:true},true),unitScreenCenter({...u,visualGarrisonHeight:0},grid,{...camera,flat:true},true));
});
