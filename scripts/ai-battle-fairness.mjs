import assert from "node:assert/strict";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {measurePathSearches} from "../src/engine/grid.ts";
import {BATTLE_CENTER,createAIControllers} from "../src/maps/session-scenarios.ts";

const seconds=Number(process.argv[2]??120),obstacles=process.argv.includes("--obstacles");
assert.ok(Number.isInteger(seconds)&&seconds>=20&&seconds<=1800);
const initial=createGameSession(createAIControllers(2),0,{scenario:{id:"battle-ai",size:800}}).checkpoint();
const army=e=>e.kind==="unit"&&e.type!=="lord";
const reflect=(c,vertical=false)=>{
 for(const u of c.entities.filter(army)){
  u.x=2*BATTLE_CENTER.x-u.x;
  if(vertical)u.y=2*BATTLE_CENTER.y-u.y;
 }
};
const swap=c=>{
 c.sides.reverse();
 for(let side=0;side<c.sides.length;side++)c.sides[side].side=side;
 for(const entity of c.entities){
  entity.side=1-entity.side;
  entity.team=entity.side===0?"player":"enemy";
  if(entity.lordSide)entity.lordSide=entity.team;
 }
};
const obstruct=c=>{
 for(let row=386;row<=413;row++){
  if(row>=396&&row<=403)continue;
  for(const col of [398,399,400,401])c.changes.push([row*800+col,{col,row,terrain:"cliff",elevation:0,walkable:false,buildable:false,naturalWalkable:false,naturalBuildable:false}]);
 }
 c.changes.sort((a,b)=>a[0]-b[0]);
};
if(obstacles)obstruct(initial);
const variants=[
 ["original",()=>{}],
 ["repeat",()=>{}],
 ["reversed",c=>c.entities.reverse()],
 ["renumbered",c=>{
  const units=c.entities.filter(army),names=units.map(u=>u.id).reverse();
  for(let i=0;i<units.length;i++)units[i].id=names[i];
 }],
 ["mirrored",reflect],
 ["sides-swapped",swap],
 ["mirrored-swapped",c=>{reflect(c);swap(c);}],
 ["rotated",c=>reflect(c,true)],
 ["rotated-swapped",c=>{reflect(c,true);swap(c);}],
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
const flip=sample=>({...sample,remaining:[...sample.remaining].reverse(),hp:[...sample.hp].reverse(),
 winner:typeof sample.winner==="number"?1-sample.winner:sample.winner});
for(const [original,relabeled] of [[0,5],[4,6],[7,8]]){
 assert.deepEqual(results[relabeled].samples,results[original].samples.map(flip),results[relabeled].variant);
 assert.deepEqual(results[relabeled].end,flip(results[original].end),results[relabeled].variant);
 assert.equal(results[relabeled].paths,results[original].paths,results[relabeled].variant);
}
if(obstacles)assert.ok(results[0].paths>0,"Obstacle fixture must exercise the A* budget");
assert.ok(results[0].end.remaining.some(n=>n<400),"Battle must incur casualties");
const normalized=results.filter(r=>!["repeat","reversed","renumbered"].includes(r.variant));
const avgLead=normalized.reduce((n,r)=>n+r.end.remaining[0]-r.end.remaining[1],0)/normalized.length;
const largestLead=Math.max(...normalized.map(r=>Math.abs(r.end.remaining[0]-r.end.remaining[1])));
console.log(JSON.stringify({seconds,obstacles,meanSideZeroLead:avgLead,maxAbsoluteLead:largestLead,
 winners:normalized.map(r=>r.end.winner),samples:normalized.map(({variant,samples})=>({variant,samples}))}));
