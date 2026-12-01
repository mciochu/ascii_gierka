import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
const players=[{id:"a",nick:"A"},{id:"b",nick:"B"}];
test("physical storage module, own inventory, checkpoint and full undo refund",()=>{
 const s=createGameSession(players,0),a=s.snapshot(0),storage=a.entities.find(e=>e.side===0&&e.type==="stockpile");
 assert.throws(()=>s.command(1,{type:"expand-storage",building:storage.id}),{status:403});
 s.command(0,{type:"expand-storage",building:storage.id});const b=s.snapshot(0),module=b.entities.find(e=>e.storageParentId===storage.id);
 assert.ok(module);assert.equal(b.players[0].stock.wood,a.players[0].stock.wood-40);assert.equal(b.players[0].stock.stone,a.players[0].stock.stone-15);
 assert.equal(b.players[0].economy.storages.find(e=>e.id===storage.id).capacitySlots,125);
 const r=restoreGameSession(JSON.parse(JSON.stringify(s.checkpoint())),0);assert.deepEqual(r.snapshot(0),b);
 r.command(0,{type:"undo-build"});const after=r.snapshot(0);assert.equal(after.entities.some(e=>e.id===module.id),false);assert.deepEqual(after.players[0].stock,a.players[0].stock);assert.equal(after.players[0].economy.storages.find(e=>e.id===storage.id).capacitySlots,100);
});
