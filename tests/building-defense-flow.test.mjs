import {advancePlatforms,buildingPlatform} from "../src/engine/building-platforms.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {reserveBuildingFootprint,resolveFootprintPlacement} from "../src/engine/placement.ts";
import {applyFortificationToTile} from "../src/engine/fortifications.ts";
import {issueGarrisonCore,advanceCrownTravel,releaseGarrisonCore} from "../src/engine/fortress-work.ts";
import {advanceBattle,advanceSpecialBuildings,createBattleProjectile,advanceBattleProjectiles} from "../src/engine/battle.ts";
import {activateSpecial} from "../src/engine/special-actions.ts";
import {CombatSpatialIndex} from "../src/engine/unit-ai.ts";
import {createFireSystemState} from "../src/engine/fire-system.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
const scenario={id:"frontier-balanced",size:200,participants:2};
const setup=()=>{const grid=createScenarioGrid(scenario),p=(c,r)=>worldPositionForCell(grid,c,r);return {grid,p,fire:createFireSystemState(),dead:[]};};
const building=(id,type,point,team="player",extra={})=>({id,structureType:type,kind:"building",team,health:100,maxHealth:100,x:point.x,y:point.y,...extra});
const unit=(id,type,point,team="player",extra={})=>({id,unitClass:type,kind:"unit",team,health:100,maxHealth:100,attackDamage:0,attackRange:300,moveSpeed:76,stance:"stand-ground",x:point.x,y:point.y,...extra});
function wall(grid,id,c,r){const e=building(id,"wall-high",worldPositionForCell(grid,c,r),"player",{fortificationKind:"wall-high",gridCol:c,gridRow:r});assert.ok(applyFortificationToTile(grid,e));return e;}
function tower(grid,id,col,row){const fp=resolveFootprintPlacement(grid,col,row,{width:3,height:3});assert.ok(fp);const e=building(id,"tower-defense",fp.center);assert.ok(reserveBuildingFootprint(grid,e,fp));return e;}
test("wall-to-tower-to-wall travel follows shared footprint edges through occupied towers and preserves blocked ground",()=>{
 const {grid,p}=setup(),t=tower(grid,"tower",42,30);
 const a=wall(grid,"a",t.footprintCol-1,t.footprintRow),b=wall(grid,"b",t.footprintCol+3,t.footprintRow+2),u=unit("u","archers",a);u.garrisonId=a.id;
 const es=[a,b,t,u];assert.match(issueGarrisonCore(grid,es,[u],b),/wchodzą/);assert.deepEqual(u.platformTravel.links,[t.id,b.id]);
 for(let i=0;i<100;i++){advancePlatforms(grid,es,.1);const cell=worldToCell(grid,u);assert.ok([a.id,b.id,t.id].includes(cell.structureId??cell.fortificationId),JSON.stringify(cell));}
 assert.equal(u.garrisonId,b.id);assert.equal(u.platformTravel,undefined);
 assert.match(issueGarrisonCore(grid,es,[u],t),/wchodzą/);for(let i=0;i<70;i++)advancePlatforms(grid,es,.1);assert.equal(u.garrisonId,t.id);
 assert.equal(worldToCell(grid,t).walkable,false);
 // Occupants do not block a tower used as a transit node.
 const occupants=Array.from({length:5},(_,i)=>({...unit("occupant"+i,"archers",p(42,30)),garrisonId:t.id}));
 u.garrisonId=a.id;u.platformId=buildingPlatform(a).id;u.heightZ=buildingPlatform(a).height;u.x=a.x;u.y=a.y;const blocked=[a,b,t,u,...occupants];assert.match(issueGarrisonCore(grid,blocked,[u],b),/wchodzą/);assert.deepEqual(u.platformTravel.links,[t.id,b.id]);for(let i=0;i<100;i++)advancePlatforms(grid,blocked,.1);assert.equal(u.garrisonId,b.id);
});
test("wolf pit is hidden until an enemy approaches, triggers once, ignores allies and elevated troops",()=>{
 const {grid,p,fire,dead}=setup(),trap=building("pit","wolf-pit",p(40,30)),ally=unit("ally","spearmen",trap),enemy=unit("enemy","spearmen",p(45,30),"enemy");
 const index=()=>new CombatSpatialIndex([trap,ally,enemy]);
 assert.equal(index().visibleTo(grid,trap,"enemy"),false);assert.equal(index().visibleTo(grid,trap,"player"),true);
 advanceSpecialBuildings(grid,[trap,ally,enemy],fire,.1,dead);assert.equal(trap.health,100);
 Object.assign(enemy,p(40,30),{garrisonId:"wall"});advanceSpecialBuildings(grid,[trap,ally,enemy],fire,.1,dead);assert.equal(trap.health,100);
 enemy.garrisonId=undefined;assert.equal(index().visibleTo(grid,trap,"enemy"),true);
 advanceSpecialBuildings(grid,[trap,ally,enemy],fire,.1,dead);assert.equal(enemy.health,10);assert.equal(trap.health,0);
 advanceSpecialBuildings(grid,[trap,ally,enemy],fire,.1,dead);assert.equal(enemy.health,10);assert.equal(ally.health,100);
});
test("tar pit requires a ready bowman at a brazier; projectile flight then ignites the pit",()=>{
 const {grid,p,fire,dead}=setup(),pit=building("pit","tar-pit",p(45,30)),archer=unit("archer","archers",p(40,30)),brazier=building("brazier","braizer",p(40,31)),es=[pit,archer,brazier],projectiles=[];
 const hooks={launch:(u,t,d)=>projectiles.push(createBattleProjectile(u,t,d,es)),fearMultiplier:()=>1};
 const actions={launch:hooks.launch,spawnDog:()=>undefined,spendPitch:()=>false};
 assert.equal(activateSpecial(grid,[pit,archer],fire,pit,actions).ok,false);
 archer.attackCooldown=1;assert.equal(activateSpecial(grid,es,fire,pit,actions).ok,false);archer.attackCooldown=0;
 assert.equal(activateSpecial(grid,es,fire,pit,actions).ok,true);assert.equal(projectiles.length,1);assert.ok(projectiles[0].incendiary);assert.equal(pit.health,100);
 assert.equal(activateSpecial(grid,es,fire,pit,actions).ok,false);
 advanceBattleProjectiles(projectiles,5,dead,new Map(es.map(e=>[e.id,e])),fire,grid,hooks);assert.equal(pit.health,0);assert.ok(fire.cells.has("45,30"));
});
test("oil consumes one pitch only on a valid shot, ignores friendly and garrisoned units, has a cooldown",()=>{
 const {grid,p,fire,dead}=setup(),pot=building("oil","oil-cauldron",p(40,30)),engineer=unit("eng","engineers",p(40,31)),enemy=unit("enemy","spearmen",p(41,30),"enemy"),friend=unit("friend","spearmen",enemy),high=unit("high","archers",enemy,"enemy",{garrisonId:"tower"});
 const es=[pot,engineer,enemy,friend,high];let stock=2;
 const actions={launch:()=>{},spawnDog:()=>undefined,spendPitch:()=>stock>0?(stock--,true):false};
 assert.equal(activateSpecial(grid,es.filter(e=>e!==engineer),fire,pot,actions).ok,false);assert.equal(stock,2);
 engineer.siegeJobId="siege";assert.equal(activateSpecial(grid,es,fire,pot,actions).ok,false);assert.equal(stock,2);engineer.siegeJobId=undefined;
 assert.equal(activateSpecial(grid,es,fire,pot,actions).ok,true);assert.equal(stock,1);assert.equal(enemy.health,100);
 assert.equal(activateSpecial(grid,es,fire,pot,actions).ok,false);assert.equal(stock,1);
 advanceSpecialBuildings(grid,es,fire,1,dead);assert.equal(enemy.health,100);
 advanceSpecialBuildings(grid,es,fire,.2,dead);assert.equal(enemy.health,40);assert.equal(friend.health,100);assert.equal(high.health,100);
 advanceSpecialBuildings(grid,es,fire,4,dead);assert.equal(activateSpecial(grid,es,fire,pot,actions).ok,true);assert.equal(stock,0);
 assert.equal(activateSpecial(grid,es,fire,pot,actions).ok,false);
 engineer.health=0;advanceSpecialBuildings(grid,es,fire,2,dead);
 assert.equal(pot.oilPreparation,undefined);assert.equal(enemy.health,40);
});
test("kennel spawns only with a target and available space, replenishes dogs and expires deployed dogs",()=>{
 const {grid,p,fire,dead}=setup(),kennel=building("kennel","dog-kennel",p(40,30),"player",{specialStock:1}),enemy=unit("enemy","spearmen",p(41,30),"enemy"),dog=unit("dog","dogs",p(40,31));
 let canSpawn=false;const actions={launch:()=>{},spendPitch:()=>false,spawnDog:()=>canSpawn?dog:undefined};
 assert.equal(activateSpecial(grid,[kennel],fire,kennel,actions).ok,false);assert.equal(activateSpecial(grid,[kennel,enemy],fire,kennel,actions).ok,false);assert.equal(kennel.specialStock,1);
 canSpawn=true;assert.equal(activateSpecial(grid,[kennel,enemy],fire,kennel,actions).ok,true);assert.equal(dog.attackTargetId,enemy.id);assert.equal(kennel.specialStock,0);
 assert.equal(activateSpecial(grid,[kennel,enemy],fire,kennel,actions).ok,false);advanceSpecialBuildings(grid,[kennel,enemy,dog],fire,20,dead);assert.equal(kennel.specialStock,1);assert.equal(dog.health,0);
});
test("tower without garrison never fires, a stationed archer supplies actual projectile damage",()=>{
 const {grid,p,fire}=setup(),t=tower(grid,"t",42,30),enemy=unit("enemy","spearmen",p(48,30),"enemy"),archer=unit("archer","archers",t,"player",{garrisonId:t.id,attackDamage:10}),es=[t,enemy],projectiles=[];
 const context={grid,entities:es,fireSystem:fire,projectiles,hooks:{launch:(u,t,d)=>projectiles.push(createBattleProjectile(u,t,d,es)),fearMultiplier:()=>1}};
 for(let i=0;i<20;i++)advanceBattle(context,.1);assert.equal(enemy.health,100);
 es.push(archer);for(let i=0;i<30;i++)advanceBattle(context,.1);assert.ok(enemy.health<100);
});
test("siege weapons cannot accept unit targets; construction engineer cannot act from a garrison",()=>{
 const s=createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0,{scenario}),cp=s.checkpoint(),own=cp.entities.find(e=>e.side===0&&e.type==="lord"),enemy=cp.entities.find(e=>e.side===1&&e.type==="lord");
 const create=(type,extra={})=>{const id="e"+(++cp.serial);cp.entities.push({...own,id,type,unitClass:type,lordSide:undefined,platformId:undefined,heightZ:undefined,garrisonId:undefined,garrisonType:undefined,...extra});return id;};
 const catapult=create("catapult"),engineer=create("engineers",{garrisonId:own.garrisonId,platformId:own.platformId,heightZ:own.heightZ,garrisonType:own.garrisonType}),r=restoreGameSession(cp,0);
 assert.throws(()=>r.command(0,{type:"attack",ids:[catapult],target:enemy.id}));assert.throws(()=>r.command(0,{type:"construct-siege",engineer,machine:"ram"}));
});
test("multi-goal civilian routing reaches an alternate entrance without crossing blocked cells",async()=>{
 const {routeToAny,walkableSegment}=await import("../src/engine/movement.ts");
 const {grid,p}=setup(),blocked=p(40,30),open=p(46,27),start=p(43,30);
 const c=worldToCell(grid,blocked);
 for(let y=c.row-1;y<=c.row+1;y++)for(let x=c.col-1;x<=c.col+1;x++)if(x!==c.col||y!==c.row)grid.tiles[y*grid.columns+x].walkable=false;
 const route=routeToAny(grid,start,[blocked,open]);assert.ok(route?.length);
 assert.deepEqual(route.at(-1),open);
 let previous=start;for(const point of route){assert.ok(walkableSegment(grid,previous,point));previous=point;}
 assert.equal(routeToAny(grid,start,[blocked],1000),null);
});
