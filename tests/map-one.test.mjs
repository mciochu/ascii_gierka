import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeMapOne, createMapOneGrid, MAP_ONE } from "../src/maps/map-01.ts";
import { findGridPath, worldToCell, tileAt } from "../src/engine/grid.ts";
import { resolveFootprintPlacement, reserveBuildingFootprint, buildingFootprintForId } from "../src/engine/placement.ts";
import { createInitialLogistics } from "../src/engine/logistics.ts";
import { CAMPFIRE, createSimulation } from "../src/engine/simulation.ts";
import { selectDemoMap, activeMap, mapSaveKey, LEGACY_MAP } from "../src/maps/active-map.ts";
await initializeMapOne();
test("map 01 decoded from supplied map preserves the imported terrain counts",()=>{
 const g=createMapOneGrid(),counts={};
 for(const t of g.tiles)counts[t.terrain]=(counts[t.terrain]??0)+1;
 assert.equal(g.columns,200);assert.equal(g.rows,200);assert.equal(g.tiles.length,40000);
 assert.deepEqual(counts,{sand:31612,oasis:2555,water:1689,forest:1148,cliff:1115,stone:1034,hill:486,iron:361});
 assert.ok(g.tiles.filter(t=>t.terrain==="water"||t.terrain==="cliff").every(t=>!t.walkable&&!t.buildable));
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
 assert.equal(mapSaveKey(1),"dominium.save.map1.v1");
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
 assert.match(menu,/await import\("\.\/main"\)/);
 assert.match(main,/initializeMapOne\(\)/);
 assert.match(world,/activeMap.id===1\?createMapOneGrid\(\):createWorldGrid\(\)/);
 assert.match(main,/mapId: activeMap.id/);
 assert.match(main,/mapSaveKey\(activeMap.id\)/);
});
