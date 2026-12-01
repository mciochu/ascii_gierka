import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorldGrid, worldToViewport, viewportToWorld } from "../src/engine/grid.ts";
import { createMinimapTransform, worldToMinimap, minimapToWorld, minimapCameraRect, minimapTerrainPixels, minimapFootprint } from "../src/engine/minimap.ts";

const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a + " != " + b);
for (const side of [200,400,800]) {
  test("minimap projection and inverse use entire " + side + " square world", () => {
    const grid = {columns:side,rows:side,tileWidth:25,tileHeight:25};
    const t = createMinimapTransform(grid, 240, 160);
    const extent = side*25;
    for (const point of [{x:0,y:0},{x:extent,y:extent},{x:extent,y:0},{x:0,y:extent},{x:1300,y:900},{x:extent*.77,y:extent*.53}]) {
      const mini = worldToMinimap(point,t);
      assert.ok(mini.x>=4-1e-7 && mini.x<=236+1e-7 && mini.y>=4-1e-7 && mini.y<=156+1e-7);
      const back = minimapToWorld(mini,t);near(back.x,point.x);near(back.y,point.y);
      const screen = worldToViewport(point,{position:{x:t.x,y:t.y},pivot:{x:0,y:0},zoom:t.scale});
      near(screen.x,mini.x);near(screen.y,mini.y);
    }
    const a=worldToMinimap({x:extent/4,y:extent/4},t), b=worldToMinimap({x:extent*.75,y:extent*.75},t);
    assert.ok(b.y>a.y);
  });
}
test("viewport rectangle uses the projected screen corners, even outside the world", () => {
  const t=createMinimapTransform({columns:200,rows:200,tileWidth:25,tileHeight:25},300,190);
  for(const zoom of [.15,1,2]){
    const camera={position:{x:300,y:-100},pivot:{x:1300,y:900},zoom};
    const rect=minimapCameraRect(t,camera,1366,768);
    const bottomRight=worldToMinimap(viewportToWorld({x:1366,y:768},camera),t);
    near(rect.x+rect.width,bottomRight.x);near(rect.y+rect.height,bottomRight.y);
  }
});
test("terrain raster preserves every tile including single-cell water and terrain changes", () => {
  const grid=createWorldGrid(200);
  const index=3*grid.columns+7;
  grid.tiles[index].terrain="water";
  const water=minimapTerrainPixels(grid);assert.equal(water.length,200*200*4);
  assert.deepEqual([...water.slice(index*4,index*4+4)],[0,150,199,255]);
  grid.tiles[index].terrain="iron";
  assert.deepEqual([...minimapTerrainPixels(grid).slice(index*4,index*4+4)],[217,93,43,255]);
});
test("buildings use reserved footprint, fortifications use a single cell", () => {
  const grid={tileWidth:25,tileHeight:25};
  assert.deepEqual(minimapFootprint(grid,{x:300,y:700,footprintCol:10,footprintRow:20,footprintWidth:5,footprintHeight:3}),{x:250,y:500,width:125,height:75});
  assert.deepEqual(minimapFootprint(grid,{x:300,y:700,gridCol:12,gridRow:27}),{x:300,y:675,width:25,height:25});
});
test("minimap avoids per-cell DOM and uses independently cached render layers",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const main=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
  const renderer=readFileSync(new URL("../src/ui/minimap.ts",import.meta.url),"utf8");
  assert.equal((html.match(/<canvas id="minimap-/g)??[]).length,3);
  assert.doesNotMatch(main,/minimapGrid.innerHTML|tile\.col \/ 4/);
  assert.match(main,/minimapRefresh >= 0\.15/);
  assert.match(renderer,/if \(this\.terrainDirty\)/);
  assert.match(renderer,/if \(!w \|\| !h\) return false/);
  assert.match(renderer,/MAX_BUFFER_SIDE = 512/);
});
test("regional overview enlarges relevant terrain but preserves shared projection and full-world inverse", async () => {
  const {minimapRegion}=await import("../src/engine/minimap.ts");
  const grid=createWorldGrid(200);
  const region=minimapRegion(grid,[{x:2400,y:650}]);
  assert.ok(region);
  const full=createMinimapTransform(grid,240,160);
  const focus=createMinimapTransform(grid,240,160,4,region);
  assert.ok(focus.scale>full.scale);
  for(const point of [{x:1300,y:900},{x:2400,y:650},{x:600,y:1170}]){
    const mini=worldToMinimap(point,focus);
    assert.ok(mini.x>=4 && mini.x<=236 && mini.y>=4 && mini.y<=156);
    const back=minimapToWorld(mini,focus);near(back.x,point.x);near(back.y,point.y);
  }
});
