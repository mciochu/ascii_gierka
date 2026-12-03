import test from "node:test";
import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {configureScenario,createAIControllers,BATTLE_ARMY} from "../src/maps/session-scenarios.ts";
test("800x800 AI battle spawns exactly 400 combatants per side, moves and fights",()=>{
 const scenario=configureScenario("battle-ai",800,0,2),players=createAIControllers(2);
 assert.throws(()=>configureScenario("battle-ai",200,0,2));
 assert.throws(()=>configureScenario("battle-ai",800,2,0));
 const s=createGameSession(players,0,{scenario}),first=s.snapshot(0),army=v=>v.entities.filter(e=>e.kind==="unit"&&e.type!=="lord");
 for(const side of [0,1]){const units=army(first).filter(e=>e.side===side);assert.equal(units.length,400);assert.equal(new Set(units.map(u=>u.x+":"+u.y)).size,400);for(const [type,n] of BATTLE_ARMY)assert.equal(units.filter(u=>u.type===type).length,n);}
 for(let i=1;i<=200;i++)s.advance(i*100,[]);
 const end=s.snapshot(0);assert.ok(army(end).some(u=>{const a=first.entities.find(e=>e.id===u.id);return Math.hypot(u.x-a.x,u.y-a.y)>50;}));
 assert.ok(army(end).length<800||army(end).some(u=>u.hp<u.maxHp),"actual combat");
 const restored=restoreGameSession(s.checkpoint(),20000);assert.deepEqual(restored.snapshot(0),end);
});
