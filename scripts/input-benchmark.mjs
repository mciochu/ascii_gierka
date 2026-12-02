import {performance} from "node:perf_hooks";
import {createWorldGrid,worldToViewport,viewportToWorld} from "../src/engine/grid.ts";
import {CombatSpatialIndex} from "../src/engine/unit-ai.ts";
import {pickVisibleUnit} from "../src/engine/selection.ts";

const percentile=(times,p)=>[...times].sort((a,b)=>a-b)[Math.min(times.length-1,Math.floor(times.length*p))];
let seed=90210;
const random=()=>{
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed/4294967296;
};
const points=Array.from({length:1200},()=>({x:random()*1600,y:random()*900}));
console.log("map,units,index_ms_median,cursor_ms_p50,cursor_ms_p95,cursor_ms_max,matches");
for(const side of [200,400,800]){
  const grid=createWorldGrid(side),middle=side*grid.tileWidth/2;
  const camera={position:{x:800,y:450},pivot:{x:middle,y:middle},zoom:.9,quarter:1};
  for(const count of [100,500,1000,5000]){
    const units=Array.from({length:count},(_,i)=>({id:"u"+i,kind:"unit",team:i%2?"player":"enemy",health:100,
      x:middle+(random()-.5)*1700,y:middle+(random()-.5)*1700,heightZ:i%30===0?75:0}));
    const times=[],buildTimes=[];
    let index, matches=0;
    for(let i=0;i<30;i++){const start=performance.now();index=new CombatSpatialIndex(units);buildTimes.push(performance.now()-start);}
    const pick=screen=>{
      const candidates=index.unitsNear(viewportToWorld(screen,camera),260+22*3/camera.zoom);
      return pickVisibleUnit(candidates,grid,camera,false,screen,22,[]);
    };
    for(const unit of units.slice(0,40))pick(worldToViewport(unit,camera));
    for(const screen of points){
      const start=performance.now();
      if(pick(screen))matches++;
      times.push(performance.now()-start);
    }
    console.log([side,count,percentile(buildTimes,.5),percentile(times,.5),percentile(times,.95),Math.max(...times),matches]
      .map((value,index)=>index<2||index>5?value:value.toFixed(3)).join(","));
  }
}
