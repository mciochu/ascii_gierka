import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createWorldGrid,worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {applyFortificationToTile,completeMoatState,canPlaceFortification} from "../src/engine/fortifications.ts";
import {advanceMoatWork,assignMoatWorkCore} from "../src/engine/fortress-work.ts";
import {advanceWorldFrame} from "../src/engine/game-core.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {createBattleProjectile} from "../src/engine/battle.ts";
import {createMatch} from "../src/engine/game-session.mjs";
import {BUILD_CATEGORIES} from "../src/ui/catalog.ts";
import {MATCH_BUILDINGS,MATCH_UNITS} from "../src/multiplayer/rules.ts";
import {RECRUITMENT_RECIPES} from "../src/engine/warfare.ts";
import {activateSpecial} from "../src/engine/special-actions.ts";

test("the entire building catalog and recruitable roster are represented by shared engine rules",()=>{
 const items=BUILD_CATEGORIES.flatMap(c=>c.items);
 assert.equal(items.length,56);
 const alias={"mercenary-post":"mercenary-camp","good-things":"good","bad-things":"bad"};
 for(const item of items)assert.ok(MATCH_BUILDINGS[alias[item.id]??item.id],item.id);
 assert.deepEqual(Object.keys(MATCH_UNITS).sort(),Object.keys(RECRUITMENT_RECIPES).sort());
 const browser=readFileSync(new URL("../src/main.ts",import.meta.url),"utf8");
 const server=readFileSync(new URL("../src/engine/game-session.mjs",import.meta.url),"utf8");
 assert.match(server,/advanceWorldFrame\(/);
 assert.doesNotMatch(browser,/advanceWorldFrame\(/);
 for(const name of ["advanceCivilianWorld","attachConstruction","orderMove","orderAttack","activateSpecial"]){assert.ok(server.includes(name),name);assert.ok(!browser.includes(name),name);}
 assert.match(browser,/runtime.command\(command\)/);
 assert.ok(readFileSync(new URL("../bin/match.mjs",import.meta.url),"utf8").length<250);
});
test("shared world frame moves units, applies ranged projectile damage and handles moat work",()=>{
 const grid=createWorldGrid();
 const tile=grid.tiles.find(t=>t.walkable&&t.buildable&&grid.tiles[t.row*grid.columns+t.col+1]?.walkable);
 const p=worldPositionForCell(grid,tile.col,tile.row);
 const q=worldPositionForCell(grid,tile.col+1,tile.row);
 const archer={id:"a",team:"player",kind:"unit",unitClass:"archers",health:40,maxHealth:40,attackRange:425,attackDamage:8,moveSpeed:82,stance:"stand-ground",...p};
 const enemy={id:"b",team:"enemy",kind:"unit",unitClass:"spearmen",health:100,maxHealth:100,attackDamage:0,attackRange:26,stance:"stand-ground",...q};
 const entities=[archer,enemy],projectiles=[],fireSystem=createFireSystemState();
 const hooks={launch:(u,t,d)=>projectiles.push(createBattleProjectile(u,t,d,entities)),fearMultiplier:()=>1};
 let cursor=0;
 for(let i=0;i<30;i++)cursor=advanceWorldFrame({grid,entities,fireSystem,projectiles,hooks},0.1,cursor,{removeDefeated:()=>{},completeMoat:()=>false,fillMoat:()=>{}});
 assert.ok(enemy.health<100);
});
test("digging AND filling a moat use the same progress function and restore terrain",()=>{
 const grid=createWorldGrid(),t=grid.tiles.find(t=>t.walkable&&t.buildable&&grid.tiles[t.row*grid.columns+t.col+1]?.walkable);
 const p=worldPositionForCell(grid,t.col,t.row),q=worldPositionForCell(grid,t.col+1,t.row);
 const moat={id:"m",team:"player",kind:"building",fortificationKind:"moat-plan",gridCol:t.col,gridRow:t.row,health:100,maxHealth:100,workProgress:0,...p};
 const unit={id:"u",kind:"unit",team:"player",unitClass:"spearmen",health:45,...q};
 assert.ok(applyFortificationToTile(grid,moat));assert.ok(assignMoatWorkCore(grid,[moat,unit],unit,moat,"dig"));
 advanceMoatWork(grid,[moat,unit],5,e=>completeMoatState(grid,e),()=>assert.fail("filled prematurely"));
 assert.equal(moat.fortificationKind,"moat");assert.equal(t.walkable,false);
 assert.ok(assignMoatWorkCore(grid,[moat,unit],unit,moat,"fill"));
 let filled=false;advanceMoatWork(grid,[moat,unit],5,()=>false,()=>{filled=true});
 assert.ok(filled);assert.equal(t.walkable,true);
});
test("network game accepts original stance commands, rejects enemy control, and exposes civilian and fire state",()=>{
 const game=createMatch([{id:"a",nick:"A"},{id:"b",nick:"B"}],0);
 const a=game.snapshot(0),b=a.entities.find(e=>e.side===1&&e.kind==="unit"),u=a.entities.find(e=>e.side===0&&e.type==="spearmen");
 assert.throws(()=>game.command(0,{type:"stance",ids:[b.id],stance:"aggressive"}),{status:403});
 assert.throws(()=>game.command(0,{type:"stance",ids:[u.id],stance:"invalid"}));
 game.command(0,{type:"stance",ids:[u.id],stance:"stand-ground"});
 assert.equal(a.civilians.length,24);assert.deepEqual(a.fires,[]);
});
