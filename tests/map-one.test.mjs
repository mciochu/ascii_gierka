import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeMapOne, createMapOneGrid, MAP_ONE } from "../src/maps/map-01.ts";
import { findGridPath, worldToCell, tileAt } from "../src/engine/grid.ts";
import { resolveFootprintPlacement, reserveBuildingFootprint, buildingFootprintForId, buildingAllowedTerrainForId } from "../src/engine/placement.ts";
import { createInitialLogistics } from "../src/engine/logistics.ts";
import { CAMPFIRE, createSimulation } from "../src/engine/simulation.ts";
import { selectDemoMap, activeMap, mapSaveKey, LEGACY_MAP } from "../src/maps/active-map.ts";
await initializeMapOne();
test("map 01 decoded from supplied map preserves the imported terrain counts",()=>{
 const g=createMapOneGrid(),counts={};
 for(const t of g.tiles)counts[t.terrain]=(counts[t.terrain]??0)+1;
 assert.equal(g.columns,200);assert.equal(g.rows,200);assert.equal(g.tiles.length,40000);
 assert.deepEqual(counts,{sand:2300,oasis:1831,forest:1070,water:1614,hill:80,cliff:662,stone:826,iron:307,rock:852,gravel:11800,scrub:8337,"thick-scrub":9722,ford:57,marsh:406,beach:110,moat:13,dunes:13});
 assert.ok(g.tiles.filter(t=>["water","cliff","rock","moat"].includes(t.terrain)).every(t=>!t.walkable&&!t.buildable));
 assert.equal(MAP_ONE.sourceSize,400);
 assert.equal(MAP_ONE.sourceSites.length,6);
 const other=createMapOneGrid();g.tiles[0].walkable=false;assert.equal(other.tiles[0].walkable,true);
});
test("map 01 has nonoverlapping legal starting buildings, aligned logistics and connected bases",()=>{
 selectDemoMap(1);
 const g=createMapOneGrid();
 const ids=[["keep","keep"],["barracks","barracks"],["mill","mill"],["storehouse","storehouse"],["stockpile","stockpile"],["enemy-keep","enemyKeep"],["enemy-stockpile","enemyStockpile"],["enemy-barracks","enemyBarracks"]];
 const centers={};
 for(const [id,key] of ids){
  const pos=MAP_ONE.start[key],t=worldToCell(g,pos);
  const p=resolveFootprintPlacement(g,t.col,t.row,buildingFootprintForId(id));
  assert.ok(p,"missing placement: "+id);assert.ok(reserveBuildingFootprint(g,{id},p));centers[id]=p.center;
 }
 for(const s of createInitialLogistics().storages)assert.deepEqual({x:s.x,y:s.y},centers[s.id]);
 const simulation=createSimulation();
 assert.deepEqual({x:simulation.worksites[0].x,y:simulation.worksites[0].y},centers.mill);
 assert.deepEqual({...CAMPFIRE},MAP_ONE.start.campfire);
 for(const key of ["campfire","guard","archers","riders","lord","enemyLord","raiders"]){
  const target=MAP_ONE.start[key];
  assert.ok(worldToCell(g,target)?.walkable,key+" must be walkable");
  assert.ok(findGridPath(g,CAMPFIRE,target),key+" must be reachable");
 }
});
test("both demos keep their independent layout and save slot",()=>{
 selectDemoMap(0);
 assert.equal(activeMap.id,0);
 assert.deepEqual({...CAMPFIRE},LEGACY_MAP.start.campfire);
 assert.equal(createInitialLogistics().storages[0].x,715);
 assert.equal(mapSaveKey(0),"dominium.save.v1");
 assert.equal(mapSaveKey(1),"dominium.save.map1.terrain2.v1");
 selectDemoMap(1);
 assert.equal(activeMap.id,1);
 assert.equal(createInitialLogistics().storages[0].x,2525);
 selectDemoMap(0);
});
test("main menu precedes lazy engine initialization, and only selected map is loaded",()=>{
 const main=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
 const world=readFileSync(new URL("../src/engine/world.ts",import.meta.url),"utf8");
 const menu=readFileSync(new URL("../src/menu.ts",import.meta.url),"utf8");
 const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
 assert.match(html,/<div id="app" hidden>/);
 assert.match(html,/src="\/src\/menu.ts"/);
 assert.doesNotMatch(html,/src="\/src\/main.ts"/);
 assert.match(menu,/launchGameRuntime\(await prepareLocalRuntime\(scenario\)\)/);
 assert.match(readFileSync(new URL("../src/runtime/game-runtime.ts",import.meta.url),"utf8"),/await import\("\.\.\/main"\)/);
 assert.match(main,/initializeMapOne\(\)/);
 assert.match(world,/export function createWorld\(root: Container, grid:WorldGrid/);
 const runtime=readFileSync(new URL("../src/runtime/local-runtime.ts",import.meta.url),"utf8");
 assert.match(runtime,/scenario.id\+"\."\+scenario.size/);
 assert.match(menu,/id==="imported-map-one"/);
});

test("rock, cliff, stone and gravel have different terrain semantics and minimap colors",async()=>{
 const {TERRAIN_RGB,minimapTerrainPixels}=await import("../src/engine/minimap.ts");
 const {isDiggableTerrain}=await import("../src/engine/grid.ts");
 const g=createMapOneGrid();
 const samples=Object.fromEntries(["stone","rock","cliff","gravel","iron","ford","marsh","water"].map(kind=>[kind,g.tiles.find(t=>t.terrain===kind)]));
 for(const k of ["rock","cliff","water"])assert.ok(!samples[k].walkable&&!samples[k].buildable);
 for(const k of ["ford","marsh","stone","iron"])assert.ok(samples[k].walkable&&!samples[k].buildable);
 assert.ok(samples.gravel.walkable&&samples.gravel.buildable);
 assert.equal(buildingAllowedTerrainForId("quarry"),"stone");
 assert.ok(isDiggableTerrain("gravel")&&!isDiggableTerrain("stone")&&!isDiggableTerrain("rock"));
 assert.equal(new Set(["stone","rock","cliff","gravel","iron"].map(k=>TERRAIN_RGB[k].join(","))).size,5);
 assert.equal(minimapTerrainPixels(g).length,40000*4);
});
