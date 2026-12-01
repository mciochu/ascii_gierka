import test from "node:test";
import assert from "node:assert/strict";
import { SPECIAL_BUILDINGS,specialSpec,specialBuildingType,horseStockAfter,canGarrisonClass,withinRadius } from "../src/engine/special-buildings.ts";
import { BUILD_CATEGORIES } from "../src/ui/catalog.ts";
import { createWorldGrid,worldPositionForCell,worldToCell,tileAt } from "../src/engine/grid.ts";
import { buildingFootprintForId,resolveFootprintPlacement,reserveBuildingFootprint,releaseBuildingFootprint,rebuildBuildingFootprints } from "../src/engine/placement.ts";
import { applyFortificationToTile,setFortificationGate,canPlaceFortification,removeFortificationFromTile } from "../src/engine/fortifications.ts";
import { canRecruitUnit,RECRUITMENT_RECIPES,unitCombatStats } from "../src/engine/warfare.ts";
import { attackRange,canStrike } from "../src/engine/unit-ai.ts";
import { expandLegacyUnitRecords } from "../src/engine/unit-save-migration.ts";
import { readFileSync } from "node:fs";

test("every additional building has a unique catalog entry, valid cost, health and footprint",()=>{
  const items=BUILD_CATEGORIES.flatMap(c=>c.items);
  for(const [type,spec] of Object.entries(SPECIAL_BUILDINGS)){
    const entry=items.find(i=>i.id===type);
    assert.ok(entry?.implemented,type);
    assert.equal(specialBuildingType("special-"+type+"-72"),type);
    assert.equal(specialSpec("special-"+type+"-72"),spec);
    assert.deepEqual(buildingFootprintForId(type),{width:spec.width,height:spec.height});
    assert.ok(spec.health>0&&[spec.wood,spec.stone,spec.gold].every(n=>Number.isInteger(n)&&n>=0),type);
  }
  assert.equal(items.filter(i=>i.id==="watchtower"||i.id.startsWith("tower")).length,5);
});
test("all added buildings reserve, restore and release the entire footprint; traps and stairs remain passable",()=>{
  const grid=createWorldGrid();
  for(const [type,spec] of Object.entries(SPECIAL_BUILDINGS)){
    let placement;
    for(let row=8;row<grid.rows-8&&!placement;row++)for(let col=8;col<grid.columns-8&&!placement;col++)placement=resolveFootprintPlacement(grid,col,row,spec);
    assert.ok(placement,type);
    const entity={id:"special-"+type+"-1",kind:"building",...placement.center,passable:spec.passable};
    assert.equal(reserveBuildingFootprint(grid,entity,placement),true,type);
    for(const c of placement.cells){const t=tileAt(grid,c.col,c.row);assert.equal(t.structureId,entity.id);assert.equal(t.walkable,!!spec.passable);assert.equal(t.buildable,false);}
    assert.equal(reserveBuildingFootprint(grid,{...entity,id:"duplicate"},placement),false);
    rebuildBuildingFootprints(grid,[entity]);
    for(const c of placement.cells)assert.equal(tileAt(grid,c.col,c.row).structureId,entity.id);
    assert.equal(releaseBuildingFootprint(grid,entity),true);
    for(const c of placement.cells){const t=tileAt(grid,c.col,c.row);assert.equal(t.structureId,null);assert.equal(t.walkable,true);assert.equal(t.buildable,true);}
  }
});
test("drawbridge can close and reopen over a moat without deleting the original moat",()=>{
  const grid=createWorldGrid(),tile=grid.tiles.find(t=>t.walkable&&t.buildable);
  const moat={id:"moat-1",fortificationKind:"moat",gridCol:tile.col,gridRow:tile.row,gateOpen:false};
  assert.ok(applyFortificationToTile(grid,moat));assert.equal(tile.walkable,false);
  assert.ok(canPlaceFortification(grid,tile.col,tile.row,"drawbridge"));
  const bridge={id:"drawbridge-2",fortificationKind:"drawbridge",gridCol:tile.col,gridRow:tile.row,gateOpen:true};
  assert.ok(applyFortificationToTile(grid,bridge));assert.equal(tile.walkable,true);
  assert.ok(setFortificationGate(grid,bridge,false));assert.equal(tile.walkable,false);
  assert.ok(setFortificationGate(grid,bridge,true));assert.equal(tile.walkable,true);
  assert.ok(removeFortificationFromTile(grid,bridge));assert.equal(tile.terrain,"moat");assert.equal(tile.walkable,false);assert.equal(tile.fortificationId,moat.id);
  assert.ok(removeFortificationFromTile(grid,moat));assert.equal(tile.walkable,true);
});
test("stables refill stock with bounded progress, including larger time steps",()=>{
  assert.deepEqual(horseStockAfter(4,29,60),{stock:4,progress:0});
  assert.deepEqual(horseStockAfter(0,29,1),{stock:1,progress:0});
  assert.deepEqual(horseStockAfter(1,0,65),{stock:3,progress:5});
  assert.deepEqual(horseStockAfter(3,29,60),{stock:4,progress:0});
  assert.deepEqual(horseStockAfter(0,0,20,4,20),{stock:1,progress:0});
});
test("guilds recruit specialists and never require a weapon or an idle worker less than one",()=>{
  for(const [type,source] of [["engineers","engineer-guild"],["laddermen","engineer-guild"],["miners","diggers-guild"]]){
    const recipe=RECRUITMENT_RECIPES[type];assert.equal(recipe.source,source);assert.deepEqual(recipe.requirements,[]);
    assert.ok(canRecruitUnit(type,1,0,"playing",recipe.goldCost));
    assert.equal(canRecruitUnit(type,0,0,"playing",recipe.goldCost),false);
    assert.equal(canRecruitUnit(type,1,0,"playing",recipe.goldCost-1),false);
    assert.equal(expandLegacyUnitRecords([{id:"recruit-"+type+"-1",count:2,x:100,y:100}]).length,2);
  }
  assert.equal(unitCombatStats("engineers").damage,0);
  assert.equal(unitCombatStats("laddermen").damage,0);
  assert.ok(unitCombatStats("dogs").speed>unitCombatStats("archers").speed);
});
test("mounted troops cannot garrison; archers on walls gain range and cannot be hit by melee from the ground",()=>{
  assert.equal(canGarrisonClass("knights"),false);assert.equal(canGarrisonClass("horse-archers"),false);assert.equal(canGarrisonClass("archers"),true);
  const grid=createWorldGrid(),tile=grid.tiles.find(t=>t.walkable&&t.buildable);
  const p=worldPositionForCell(grid,tile.col,tile.row);
  const archer={id:"archer",kind:"unit",team:"player",health:40,unitClass:"archers",attackRange:425,...p};
  const enemy={id:"enemy",kind:"unit",team:"enemy",health:100,attackRange:26,...p};
  assert.equal(attackRange(grid,{...archer,garrisonId:"wall-1"},enemy),attackRange(grid,archer,enemy)+100);
  assert.equal(canStrike(grid,enemy,{...archer,garrisonId:"wall-1"}),false);
  assert.ok(canStrike(grid,archer,enemy));assert.ok(withinRadius(p,p,1));
});
test("placement routes and persistence cover the new structures, upgrades and bridge", () => {
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const engine=read("src/engine/game-session.mjs"),view=read("src/rendering/session-world.ts");
 for(const item of ["crenellations","drawbridge","special","garrison","checkpoint"])assert.ok(engine.includes(item),item);
 for(const field of ["crenellated","garrisonId","specialStock"])assert.ok(view.includes("record."+field),field);
 assert.match(read("src/engine/battle.ts"),/advanceSpecialBuildings/);assert.match(read("src/engine/game-core.ts"),/advanceGarrisons/);
 });
