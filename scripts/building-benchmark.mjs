import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {initRustEngine} from "../src/engine/rust-engine.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {MATCH_BUILDINGS,BUILD_LIMIT} from "../src/engine/game-definitions.ts";
import {validateBuild,attachConstruction} from "../src/engine/construction.ts";
import {createScenarioGrid,scenarioHunting} from "../src/maps/session-scenarios.ts";
import {reserveBuildingFootprint} from "../src/engine/placement.ts";
import {applyFortificationToTile} from "../src/engine/fortifications.ts";
import {worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {syncPopulationCounters,syncResourceCounters} from "../src/engine/simulation.ts";
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
const total=Number(process.argv[2]??100),size=Number(process.argv[3]??400),participants=4;
assert.ok(Number.isInteger(total)&&total>=32&&total<=500);
const scenario={id:"frontier-balanced",size,participants},players=Array.from({length:participants},(_,i)=>({id:"p"+i,nick:"P"+i}));
const base=createScenarioGrid(scenario),grid=createScenarioGrid(scenario),cp=createGameSession(players,0,{scenario}).checkpoint();
for(const [i,tile] of cp.changes)grid.tiles[i]={...tile};
const mix=["hovel","wall-low","woodcutter","apple-orchard","wall-high","bowyer","wheat-farm","mill","bakery","wall-low","watchtower","well","hop-farm","brewery","inn","wall-high","market"];
for(const s of cp.sides){
 const owned=cp.entities.filter(e=>e.side===s.side&&e.kind==="building"),keep=owned.find(e=>e.type==="keep"),target=Math.floor(total/participants)+(s.side<total%participants?1:0);
 const econ=s.economy;econ.gold=s.stock.gold=100000;
 for(const store of econ.logistics.storages){store.capacitySlots=10000;if(store.type==="stockpile")Object.assign(store.inventory,{wood:20000,stone:20000,wheat:200,hops:200,flour:200,beer:200,iron:200});if(store.type==="granary")store.inventory.apples=2000;}
 syncResourceCounters(econ);for(const store of econ.logistics.storages)for(const [k,v] of Object.entries(store.inventory))s.stock[k]=v;
 // Fixed artificial population; this is a stress fixture, not a balance test.
 const source=econ.villagers[0];for(let i=econ.villagers.length;i<Math.max(20,Math.floor(target*.7));i++){econ.villagers.push({...structuredClone(source),id:"villager-"+(i+1),status:"idle",worksiteId:undefined,returnWorksiteId:undefined,targetX:undefined,targetY:undefined,moveTarget:undefined,movementQueue:[],role:"laborer",cargo:undefined,x:s.campfire.x,y:s.campfire.y});}
 econ.nextVillagerId=econ.villagers.length+1;econ.housing=econ.villagers.length+20;syncPopulationCounters(econ);
 const anchor=worldToCell(grid,keep),candidates=[];
 for(let dy=-25;dy<=25;dy++)for(let dx=-25;dx<=25;dx++){const p=worldPositionForCell(grid,anchor.col+dx,anchor.row+dy);if(p&&Math.hypot(p.x-keep.x,p.y-keep.y)<650)candidates.push(p);}
 candidates.sort((a,b)=>Math.hypot(a.x-keep.x,a.y-keep.y)-Math.hypot(b.x-keep.x,b.y-keep.y));
 const start=owned.length;
 for(let i=start;i<target;i++){
  let added=false;
  for(const type of [mix[(i-start)%mix.length],"wall-low"]){
   const rule=MATCH_BUILDINGS[type];
   for(const p of candidates){
    const place=validateBuild(grid,cp.entities,{team:keep.team,stock:s.stock,worksites:econ.worksites,maxBuildings:target+1},scenarioHunting(scenario),type,p.x,p.y);
    if(!place.ok)continue;
    const entity={id:"e"+(++cp.serial),side:s.side,team:keep.team,kind:"building",type,structureType:type,x:place.footprint?.center.x??place.point.x,y:place.footprint?.center.y??place.point.y,health:rule.hp,maxHealth:rule.hp,size:rule.size,width:rule.width,height:rule.height,passable:rule.passable,workers:0,progress:0};
    if(type.startsWith("wall-")){entity.fortificationKind=type;const t=worldToCell(grid,entity);entity.gridCol=t.col;entity.gridRow=t.row;assert.ok(applyFortificationToTile(grid,entity));}else assert.ok(reserveBuildingFootprint(grid,entity,place.footprint));
    entity.construction=attachConstruction(econ,entity,type,place.source);
    cp.entities.push(entity);added=true;break;
   }
   if(added)break;
  }
  assert.ok(added,"fixture cannot place "+i+" for "+s.side);
 }
}
cp.changes=[];for(let i=0;i<grid.tiles.length;i++){const a=base.tiles[i],b=grid.tiles[i];if(["terrain","walkable","buildable","structureId","fortificationId"].some(k=>a[k]!==b[k]))cp.changes.push([i,b]);}
const session=restoreGameSession(cp,0),ids=players.map(p=>p.id),times=[],snapshots=[],bytes=[];
for(let i=1;i<=200;i++){let t=performance.now();session.advance(i*100,ids);if(i>20){times.push(performance.now()-t);t=performance.now();const snap=session.snapshot(0);snapshots.push(performance.now()-t);bytes.push(Buffer.byteLength(JSON.stringify(snap)));}}
const snap=session.snapshot(0),summarize=a=>({mean:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2),p95:+[...a].sort((a,b)=>a-b)[Math.floor(a.length*.95)].toFixed(2),max:+Math.max(...a).toFixed(2)});
console.log(JSON.stringify({requested:total,buildings:snap.entities.filter(e=>e.kind==="building").length,workers:snap.civilians.length,size,participants,limit:BUILD_LIMIT*participants,syntheticBeyondLimit:total>BUILD_LIMIT*participants,tickMs:summarize(times),snapshotMs:summarize(snapshots),meanFullBytes:Math.round(bytes.reduce((a,b)=>a+b,0)/bytes.length),rssMiB:Math.round(process.memoryUsage().rss/1048576),scope:"headless synthetic fixture, 20 s simulation, not FPS"}));

