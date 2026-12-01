import test from "node:test";
import assert from "node:assert/strict";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";
import {MATCH_BUILDINGS,canonicalBuildingId} from "../src/engine/game-definitions.ts";
import {BUILDING_ICON_PATHS,buildingIconPath} from "../src/ui/building-icons.ts";
test("every catalog building has a unique explicitly designed icon",()=>{
 const items=BUILD_CATEGORIES.flatMap(c=>c.items);
 const paths=items.map(i=>{const p=buildingIconPath(i.id);assert.ok(p,i.id);assert.ok(p.startsWith("M"),i.id);return p;});
 assert.equal(new Set(paths).size,items.length);
});
test("all engine building types and catalog aliases have consistent icon identities",()=>{
 for(const id of Object.keys(MATCH_BUILDINGS))assert.ok(buildingIconPath(id),id);
 for(const item of BUILD_CATEGORIES.flatMap(c=>c.items))assert.equal(buildingIconPath(item.id),buildingIconPath(canonicalBuildingId(item.id)),item.id);
 assert.equal(new Set(Object.values(BUILDING_ICON_PATHS)).size,Object.keys(BUILDING_ICON_PATHS).length);
 assert.equal(buildingIconPath("not-a-building"),undefined);
});
