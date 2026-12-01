import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SURFACE_PALETTE, rasterTerrainRegion, surfaceResolution } from "../src/engine/terrain-texture.ts";
import { normalizeEffulgenceSettings } from "../src/engine/effulgence.ts";
const grid=(kinds,columns,rows)=>({columns,rows,tileWidth:25,tileHeight:25,heightStep:3,tiles:kinds.map((terrain,i)=>({terrain,col:i%columns,row:Math.floor(i/columns),elevation:0,walkable:terrain!=="water",buildable:terrain!=="water"}))});
test("surface noise is deterministic, varied, dark and does not change terrain data",()=>{
 const g=grid(["oasis","oasis","oasis","oasis"],2,2),before=JSON.stringify(g);
 const region={col:0,row:0,columns:2,rows:2};
 const a=rasterTerrainRegion(g,region),b=rasterTerrainRegion(g,region);
 assert.deepEqual(a,b);assert.equal(JSON.stringify(g),before);
 assert.equal(a.length,24*24*4);
 const greens=[];for(let i=0;i<a.length;i+=4){greens.push(a[i+1]);assert.equal(a[i+3],255);assert.ok(a[i+1]>a[i]&&a[i+1]>a[i+2]);assert.ok(a[i+1]<90);}
 assert.ok(new Set(greens).size>10);
});
test("chunked surfaces exactly match the same region rendered as a single texture",()=>{
 const g=grid(["scrub","water","stone","forest","water","gravel"],3,2),r=12;
 const all=rasterTerrainRegion(g,{col:0,row:0,columns:3,rows:2},r);
 const chunk=rasterTerrainRegion(g,{col:1,row:0,columns:2,rows:2},r);
 for(let y=0;y<2*r;y++)assert.deepEqual(chunk.slice(y*2*r*4,(y+1)*2*r*4),all.slice((y*3*r+r)*4,(y*3*r+3*r)*4));
});
test("water and green land retain separate hues at the actual tile boundary",()=>{
 const g=grid(["oasis","water"],2,1),p=rasterTerrainRegion(g,{col:0,row:0,columns:2,rows:1},12);
 for(let y=0;y<12;y++)for(let x=0;x<24;x++){
  const i=(y*24+x)*4;
  if(x<12)assert.ok(p[i+1]>p[i+2]);
  else assert.ok(p[i+2]>p[i]);
 }
 assert.notDeepEqual(SURFACE_PALETTE.rock,SURFACE_PALETTE.stone);
});
test("texture size is bounded for future larger maps, settings remain backward-compatible",()=>{
 for(const size of [200,400,800])assert.ok(size*surfaceResolution({columns:size,rows:size})<=2400);
 assert.equal(normalizeEffulgenceSettings({terrainTexture:0}).terrainTexture,0);
 assert.equal(normalizeEffulgenceSettings({terrainTexture:140}).terrainTexture,100);
 assert.equal(normalizeEffulgenceSettings({}).terrainTexture,100);
});
test("surface is independent of glyphs, invalidated on terrain changes and reset on load",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.match(read("src/engine/world.ts"),/root.addChild\(surface.root, layers.terrain, surface.foundations/);
 assert.match(read("src/main.ts"),/replicatedWorld!\.reset\(snapshot.scenario/);
 assert.match(read("src/rendering/session-world.ts"),/if\(grid\)this.world.grid.tiles=grid.tiles/);
 assert.match(read("src/main.ts"),/world.surface.invalidateTerrain\(\)/);
 assert.match(read("src/engine/terrain-surface.ts"),/for\(const chunk of this.dirty\)this.paint\(chunk\)/);
 assert.match(read("src/engine/terrain-surface.ts"),/if\(key===this.foundationKey\)return/);
});
