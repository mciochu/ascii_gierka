import test from "node:test";
import assert from "node:assert/strict";
import {removeRetiredSaves,RETIRED_SAVE_KEYS} from "../src/runtime/retired-saves.ts";

test("retirement removes only historical singleplayer save slots and is idempotent",()=>{
 const old=["dominium.save.v1","dominium.save.map1.v1","dominium.save.map1.terrain2.v1"];
 assert.deepEqual([...RETIRED_SAVE_KEYS],old);
 const keep=[["dominium.session.v1.frontier-balanced.200","checkpoint"],["dominium.session.v1.imported-map-one.200","map checkpoint"],["dominium.session.v1.frontier-balanced.800.4","large checkpoint"],["dominium.effulgence.v1","visual settings"],["other.app.save","unrelated"]];
 const store=new Map([...old.map(k=>[k,"old format"]),...keep]);
 const storage={removeItem:key=>store.delete(key)};
 removeRetiredSaves(storage);removeRetiredSaves(storage);
 assert.deepEqual([...store],keep);
});
