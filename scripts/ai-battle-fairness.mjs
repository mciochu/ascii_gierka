import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {measurePathSearches} from "../src/engine/grid.ts";
import {BATTLE_CENTER,createAIControllers} from "../src/maps/session-scenarios.ts";

const seconds=Number(process.argv[2]??90);
assert.ok(Number.isInteger(seconds)&&seconds>=20&&seconds<=1800);
const initial=createGameSession(createAIControllers(2),0,{scenario:{id:"battle-ai",size:800}}).checkpoint();
const army=e=>e.kind==="unit"&&e.type!=="lord";
const variants=[
 ["original",()=>{}],
 ["repeat",()=>{}],
 ["reversed",c=>c.entities.reverse()],
 ["renumbered",c=>{
  const units=c.entities.filter(army),names=units.map(u=>u.id).reverse();
  for(let i=0;i<units.length;i++)units[i].id=names[i];
 }],
 ["mirrored",c=>{for(const u of c.entities.filter(army))u.x=2*BATTLE_CENTER.x-u.x;}],
 ["sides-swapped",c=>{for(const u of c.entities.filter(army)){u.side=1-u.side;u.team=u.side===0?"player":"enemy";}}],
 ["rotated",c=>{for(const u of c.entities.filter(army)){u.x=2*BATTLE_CENTER.x-u.x;u.y=2*BATTLE_CENTER.y-u.y;}}],
];
const results=[];
for(const [variant,modify] of variants){
 const cp=structuredClone(initial);modify(cp);
 const session=restoreGameSession(cp),start=performance.now(),finishPaths=measurePathSearches(),samples=[];
 const report=()=>{
  const snap=session.snapshot(0),units=snap.entities.filter(army);
  const remaining=[0,0],hp=[0,0];for(const u of units){remaining[u.side]++;hp[u.side]+=u.hp;}
  return {tick:snap.tick,remaining,hp:hp.map(n=>Math.round(n*100)/100),winner:snap.winner};
 };
 for(let i=1;i<=seconds*10&&session.phase==="playing";i++){
  session.advance(i*100,[]);
  if(i%300===0)samples.push(report());
 }
 const end=report(),paths=finishPaths();
 results.push({variant,end,samples,paths});
 console.log(JSON.stringify({variant,...end,paths,runtimeSeconds:(performance.now()-start)/1000}));
}
for(const replay of results.slice(1,4)){
 assert.deepEqual(replay.samples,results[0].samples,replay.variant);
 assert.deepEqual(replay.end,results[0].end,replay.variant);
}
assert.ok(results[0].end.remaining.some(n=>n<400),"Battle must incur casualties");
const normalized=results.filter(r=>r.variant!=="repeat");
const avgLead=normalized.reduce((n,r)=>n+r.end.remaining[0]-r.end.remaining[1],0)/normalized.length;
const largestLead=Math.max(...normalized.map(r=>Math.abs(r.end.remaining[0]-r.end.remaining[1])));
console.log(JSON.stringify({seconds,meanSideZeroLead:avgLead,maxAbsoluteLead:largestLead,
 winners:normalized.map(r=>r.end.winner),samples:normalized.map(({variant,samples})=>({variant,samples}))}));
