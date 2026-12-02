import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {initRustEngine} from "../src/engine/rust-engine.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {MATCH_BUILDINGS,BUILD_LIMIT} from "../src/engine/game-definitions.ts";
import {validateBuild,attachConstruction} from "../src/engine/construction.ts";
import {createScenarioGrid,scenarioHunting} from "../src/maps/session-scenarios.ts";
import {reserveBuildingFootprint} from "../src/engine/placement.ts";
import {applyFortificationToTile} from "../src/engine/fortifications.ts";
import {measurePathSearches,worldPositionForCell,worldToCell} from "../src/engine/grid.ts";
import {syncPopulationCounters,syncResourceCounters} from "../src/engine/simulation.ts";
import {createSnapshotDelta} from "../src/networking/snapshot-delta.ts";
await initRustEngine(await readFile(new URL("../public/wasm/dominium_engine.wasm",import.meta.url)));
const total=Number(process.argv[2]??100),size=Number(process.argv[3]??400),participants=4;
assert.ok(Number.isInteger(total)&&total>=32&&total<=1000);
const scenario={id:"frontier-balanced",size,participants},players=Array.from({length:participants},(_,i)=>({id:"p"+i,nick:"P"+i}));
const base=createScenarioGrid(scenario),grid=createScenarioGrid(scenario),cp=createGameSession(players,0,{scenario}).checkpoint();
const hunting=scenarioHunting(scenario);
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
    if(!worldToCell(grid,p)?.buildable)continue;
    const place=validateBuild(grid,cp.entities,{team:keep.team,stock:s.stock,worksites:econ.worksites,maxBuildings:target+1},hunting,type,p.x,p.y);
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
const session=restoreGameSession(cp,0),ids=players.map(p=>p.id),times=[],snapshots=[],fullBytes=[],wireBytes=[];
for(let i=1;i<=20;i++)session.advance(i*100,ids);
let previous=session.snapshot(0),rss=process.memoryUsage().rss;
const stopCounting=measurePathSearches(),startCpu=process.cpuUsage(),started=performance.now();
for(let i=21;i<=200;i++){
 let t=performance.now();session.advance(i*100,ids);times.push(performance.now()-t);
 t=performance.now();const snap=session.snapshot(0);snapshots.push(performance.now()-t);
 const full={kind:"snapshot",revision:i,match:snap};
 const message=i%50===0?full:{kind:"delta",revision:i,baseRevision:i-1,delta:createSnapshotDelta(previous,snap)};
 fullBytes.push(Buffer.byteLength(JSON.stringify(full)));wireBytes.push(Buffer.byteLength(JSON.stringify(message)));
 previous=snap;
 if(i%10===0)rss=Math.max(rss,process.memoryUsage().rss);
}
const wallMs=performance.now()-started,cpu=process.cpuUsage(startCpu),pathSearches=stopCounting();
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const summarize=a=>{
 const sorted=[...a].sort((x,y)=>x-y),q=p=>sorted[Math.ceil(p*a.length)-1];
 return Object.fromEntries(Object.entries({mean:mean(a),median:q(.5),p95:q(.95),p99:q(.99),max:q(1)}).map(([k,v])=>[k,+v.toFixed(2)]));
};
console.log(JSON.stringify({requested:total,buildings:previous.entities.filter(e=>e.kind==="building").length,
 workers:previous.civilians.length,size,participants,limit:BUILD_LIMIT*participants,syntheticBeyondLimit:total>BUILD_LIMIT*participants,
 tickMs:summarize(times),snapshotMs:summarize(snapshots),meanFullBytes:Math.round(mean(fullBytes)),
 meanWireBytes:Math.round(mean(wireBytes)),pathSearches,rssMiB:Math.round(rss/1048576),
 cpuMs:Math.round((cpu.user+cpu.system)/1000),wallMs:Math.round(wallMs),scope:"headless synthetic fixture, 20 simulated seconds, one viewer"}));

