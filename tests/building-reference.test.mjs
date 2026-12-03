import test from "node:test";
import assert from "node:assert/strict";
import {REFERENCE_LAYOUTS,activeBuildingLayout,referenceLocalCells} from "../src/engine/building-reference.ts";
import {buildingFootprintForId} from "../src/engine/placement.ts";
test("native reference contains exact compound counts",()=>{
 for(const [id,n] of Object.entries({castle:117,stone_barracks:100,mercenary_post:100,bedouin_stockade:100,engineers_guild:50,tunnellers_guild:50,oil_smelter:32,quarry:40,large_gate_bridge:74,cathedral:169,apple_orchard:100,wheat_farm:81})){
  const r=REFERENCE_LAYOUTS[id];assert.equal(r.cells.length,n);assert.equal(new Set(r.cells.map(c=>c.slice(0,2).join(","))).size,n);
 }
});
test("main footprint dimensions and auxiliary walkability are separate",()=>{
 assert.equal(buildingFootprintForId("cathedral").width,13);
 assert.equal(buildingFootprintForId("tower-square").width,6);
 assert.equal(activeBuildingLayout("barracks").width,5);
 const cells=referenceLocalCells("stone_barracks");assert.equal(cells.filter(c=>c.blocked).length,28);assert.equal(cells.filter(c=>!c.blocked).length,72);
 assert.equal(activeBuildingLayout("gate-large"),undefined);
});
