import {BUILD_TERRITORY,MATCH_BUILDINGS} from "../game-definitions.ts";
import {PRODUCTION_RECIPES,RESOURCE_DEFINITIONS} from "../economy-rules.ts";
import {storageExpansionPoints} from "../construction.ts";
import {buildingPlatform} from "../building-platforms.ts";
import {isDiggableTerrain,tileAt,worldToCell,worldPositionForCell} from "../grid.ts";
import {destinationCandidates} from "../movement.ts";
import {canWorkMoat} from "../warfare.ts";
import {distance} from "./analysis.mjs";

const terrainCache=new WeakMap();
const steps=[[-1,0],[1,0],[0,-1],[0,1]];
export const walls=["wall-low","wall-high"];
export const gates=["gate-small","gate-large","drawbridge"];
const towers=["watchtower","tower-defense","tower-square","tower-round","towers"];

function terrainAround(grid,keep){
 let cache=terrainCache.get(grid);
 if(!cache){cache=new Map();terrainCache.set(grid,cache);}
 const anchor=worldToCell(grid,keep),key=anchor.col+":"+anchor.row;
 if(cache.has(key))return cache.get(key);
 const points=[],radius=Math.ceil(BUILD_TERRITORY/grid.tileWidth);
 for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
  const t=tileAt(grid,anchor.col+x,anchor.row+y);
  if(!t)continue;
  const p=worldPositionForCell(grid,t.col,t.row);
  if(distance(p,keep)<=BUILD_TERRITORY)points.push({...p,col:t.col,row:t.row,terrain:t.terrain});
 }
 cache.set(key,points);
 return points;
}

function accesses(grid,building){
 if(building.fortificationKind)return gates.includes(building.type)?[worldToCell(grid,building)].filter(Boolean):[];
 const platform=buildingPlatform(building);
 if(platform)return [worldToCell(grid,platform.gate),worldToCell(grid,platform.approach)].filter(Boolean);
 const {footprintCol:x,footprintRow:y,footprintWidth:w,footprintHeight:h}=building;
 if(x===undefined)return building.gateOpen!==undefined?[worldToCell(grid,building)].filter(Boolean):[];
 return [[x-1,y+Math.floor(h/2)],[x+w,y+Math.floor(h/2)],[x+Math.floor(w/2),y-1],[x+Math.floor(w/2),y+h]]
  .map(([c,r])=>tileAt(grid,c,r)).filter(t=>t?.walkable);
}

export function placementCandidates(world,type,limit){
 const {grid,keep,buildings,enemy,threat,side}=world;
 const rule=MATCH_BUILDINGS[type],recipe=PRODUCTION_RECIPES[rule.production];
 const required=["oasis","stone","iron","tar"].includes(recipe?.source)?recipe.source:null;
 const storage=recipe&&side.economy.logistics.storages.filter(s=>s.type===RESOURCE_DEFINITIONS[recipe.output.resource]?.storage);
 const forest=recipe?.source==="forest",deer=recipe?.source==="deer";
 const nearest=(p,choices)=>choices.length?Math.min(...choices.map(o=>distance(p,o))):0;
 const points=terrainAround(grid,keep);
 const hunting=deer?world.hunting.filter(p=>world.sourceAvailable("deer",p)):[];
 const input=recipe?.input&&side.economy.logistics.storages.filter(s=>s.type===RESOURCE_DEFINITIONS[recipe.input.resource]?.storage);
 const forests=forest?points.filter(p=>p.terrain==="forest"&&world.sourceAvailable("forest",p)).filter((_,i)=>i%4===0):[];
 const origins=type==="ox-tether"?buildings.filter(b=>b.type==="quarry"&&!side.economy.worksites.some(s=>s.oxTetherFor===b.id)):null;
 const protectedTiles=new Set(buildings.flatMap(b=>accesses(grid,b)));
 const camp=keep.campfire??keep,face=enemy??{x:keep.x+200,y:keep.y};
 const dx=face.x-keep.x,dy=face.y-keep.y,length=Math.hypot(dx,dy)||1;
 const front={x:dx/length,y:dy/length};
 const desired=rule.storage?{x:keep.x-front.x*175,y:keep.y-145}:rule.source?{x:keep.x-front.x*210,y:keep.y}:
  rule.housing?{x:keep.x-front.x*260,y:keep.y+115}:isDefensive(type)?{x:keep.x+front.x*235,y:keep.y+front.y*235}:keep;
 const attempts=[];
 for(const p of points){
  const tile=tileAt(grid,p.col,p.row),radius=distance(p,keep);
  if(!tile?.walkable||radius<112||tile.structureId||tile.fortificationId)continue;
  if(required?tile.terrain!==required:!tile.buildable||tile.terrain==="oasis")continue;
  if(origins&&(!origins.length||nearest(p,origins)>130))continue;
  if(forest&&(!forests.length||nearest(p,forests)>recipe.sourceRange))continue;
  if(deer&&(!hunting.length||nearest(p,hunting)>recipe.sourceRange))continue;
  const left=p.col-Math.floor((rule.width-1)/2),top=p.row-Math.floor((rule.height-1)/2);
  let safe=true,exits=0;
  for(let y=top;y<top+rule.height&&safe;y++)for(let x=left;x<left+rule.width;x++){
   const t=tileAt(grid,x,y);
   if(!t||t.campfireOwner||t.keepEntranceId||t.structureId||t.fortificationId||protectedTiles.has(t)){safe=false;break;}
  }
  if(!safe||distance(p,camp)<90)continue;
  for(const [x,y] of steps){
   const t=tileAt(grid,p.col+x*(Math.ceil(rule.width/2)+1),p.row+y*(Math.ceil(rule.height/2)+1));
   if(t?.walkable)exits++;
  }
  if(exits<2)continue;
  const depot=storage?.length?nearest(p,storage):0,source=forest?nearest(p,forests):deer?nearest(p,hunting):0;
  const inbound=input?.length?nearest(p,input):0;
  const danger=threat.target&&!isDefensive(type)?Math.max(0,250-distance(p,threat.target)):0;
  const score=distance(p,desired)*.55+depot*.6+inbound*.36+source*.8+danger*2-exits*30;
  attempts.push({x:p.x,y:p.y,score});
 }
 return attempts.sort((a,b)=>a.score-b.score||a.y-b.y||(a.x-b.x)*Math.sign(front.x||1)).slice(0,limit);
}

const isDefensive=type=>towers.includes(type)||["braizer","wolf-pit","dog-kennel","tar-pit","oil-cauldron"].includes(type);

export function expansionCandidates(world,id){
 const root=world.byId.get(id);
 if(!root)return [];
 const modules=world.buildings.filter(b=>b.id===id||b.storageParentId===id);
 const protectedBuildings=world.buildings.filter(b=>!modules.includes(b));
 const protectedTiles=new Set(protectedBuildings.flatMap(b=>accesses(world.grid,b)));
 return storageExpansionPoints(root,modules).filter(p=>{
  const tile=worldToCell(world.grid,p);
  if(!tile)return false;
  const x=tile.col-Math.floor((root.footprintWidth-1)/2),y=tile.row-Math.floor((root.footprintHeight-1)/2);
  for(let r=y;r<y+root.footprintHeight;r++)for(let c=x;c<x+root.footprintWidth;c++)if(protectedTiles.has(tileAt(world.grid,c,r)))return false;
  return true;
 });
}

export function planCastle(world,offer,mode){
 const {keep,buildings,enemy,grid,threat,units,state}=world;
 const cell=grid.tileWidth,front=state.castleFront??enemy??{x:keep.x+1,y:keep.y};
 const horizontal=Math.abs(front.x-keep.x)>=Math.abs(front.y-keep.y);
 const x=horizontal?Math.sign(front.x-keep.x):0,y=horizontal?0:Math.sign(front.y-keep.y);
 const origin=worldToCell(grid,keep);
 const at=(d,s)=>worldPositionForCell(grid,origin.col+x*d+y*s,origin.row+y*d+x*s);
 if(!at(10,0))return;
 const forts=buildings.filter(b=>walls.includes(b.type)||gates.includes(b.type)||towers.includes(b.type)||b.type==="stairs");
 const relevant=mode==="ai-castle"||threat.level>=1||state.goal!=="develop"&&world.stock.stone>=85;
 if(!relevant)return;
 const priority=mode==="ai-castle"?90:64+threat.level*4;
 const available=buildings.filter(b=>!b.storageParentId);
 const same=(b,p)=>p&&worldToCell(grid,b)===worldToCell(grid,p);
 const protectedTiles=new Set(buildings.flatMap(b=>accesses(grid,b)));
 const build=(type,p,key,pr=priority)=>{
  if(p&&!protectedTiles.has(worldToCell(grid,p)))offer({type:"build",building:type,x:p.x,y:p.y},pr,"castle",key);
 };
 const gate=forts.find(b=>gates.includes(b.type)&&distance(b,at(10,0))<cell*3);
 if(!gate){
  const gateType=world.stock.stone>175&&world.stock.wood>120?"gate-large":"gate-small";
  for(const s of [0,-1,1,-2,2])if(at(10,s))build(gateType,at(10,s),"front-gate-"+s,priority+4-Math.abs(s)*2);
  return;
 }
 if(!gate.gateOpen&&!threat.level)offer({type:"gate",building:gate.id},priority+3,"castle","open:"+gate.id);
 const gateCell=worldToCell(grid,gate);
 const flank=(d,s)=>worldPositionForCell(grid,gateCell.col+x*d+y*s,gateCell.row+y*d+x*s);
 for(const shift of [1,-1,2,-2,3,-3,4,-4]){
  const p=flank(0,shift);
  if(!forts.some(b=>same(b,p)))build(world.stock.stone>=70?"wall-high":"wall-low",p,"front-wall-"+shift,priority-Math.abs(shift));
 }
 if(forts.filter(b=>walls.includes(b.type)).length<4)return;
 if(!forts.some(b=>b.type==="stairs")){
  for(const shift of [2,-2,3,-3])if(forts.some(b=>walls.includes(b.type)&&same(b,flank(0,shift))))build("stairs",flank(-1,shift),"front-stairs-"+shift,priority-2);
 }
 for(const wall of forts.filter(b=>b.type==="wall-high"&&!b.crenellated)){
  offer({type:"build",building:"crenellations",x:wall.x,y:wall.y},priority-8,"castle","crenellations:"+wall.id);
 }
 if(!forts.some(b=>towers.includes(b.type))){
  const type=world.stock.stone>=240&&world.stock.wood>=160?"tower-square":"watchtower";
  offer({type:"build",building:type},priority-3,"castle","front-tower");
 }
 // A lateral ditch leaves the road through the gate open throughout construction.
 const moat=available.find(b=>["moat","moat-plan"].includes(b.type));
 const p=moat??[flank(2,3),flank(2,-3),flank(3,3),flank(3,-3),flank(2,2),flank(2,-2)].find(point=>{
  const tile=point&&worldToCell(grid,point);
  return tile?.walkable&&tile.buildable&&!tile.structureId&&!protectedTiles.has(tile)&&isDiggableTerrain(tile.terrain);
 });
 const diggers=units.filter(u=>canWorkMoat(u.type)&&!u.garrisonId&&!u.siegeJobId&&!u.attackMoveTarget&&!u.attackTargetId&&!u.moveTarget).slice(0,2);
 if(diggers.length&&p){
  if(!moat)build("moat-plan",p,"outer-ditch",priority-6);
  else if(moat.type==="moat-plan"&&!units.some(u=>u.moatWorkTargetId===moat.id))offer({type:"moat",building:moat.id,ids:diggers.map(u=>u.id),mode:"dig"},priority-5,"castle");
 }
 if(moat?.type==="moat"&&!available.some(b=>gates.includes(b.type)&&same(b,p)||b.type==="bridge"&&same(b,p))){
  const blockers=units.filter(u=>distance(u,p)<40&&!u.garrisonId&&!u.siegeJobId&&!u.attackTargetId&&!u.moveTarget);
  if(blockers.length){
   const exit=destinationCandidates(grid,{x:p.x-3*cell*x,y:p.y-3*cell*y},3).find(q=>distance(q,p)>=65);
   if(exit)offer({type:"move",ids:blockers.map(u=>u.id),...exit},priority-7,"castle","clear-crossing");
  }else build(world.stock.wood>120&&world.stock.stone>=10?"drawbridge":"bridge",p,"outer-crossing",priority-8);
 }
 const extend=mode==="ai-castle"||state.goal!=="develop"&&world.stock.stone>=170;
 if(!extend)return;
 // Complete the perimeter a panel at a time. Leave a second gate by the keep
 // courtyard, and preserve existing access tiles if the terrain is cramped.
 const layout=(rear,north,south)=>{
  const cells=[];
  for(let lateral=north;lateral<=south;lateral++){
   cells.push([rear,lateral]);
   if(Math.abs(lateral)>4)cells.push([0,lateral]);
  }
  for(let depth=rear+1;depth<0;depth++)cells.push([depth,north],[depth,south]);
  return cells;
 };
 if(!state.castleLayout){
  let best=-Infinity;
  for(const rear of [-14,-15,-16,-17])for(const north of [-5,-6,-7])for(const south of [5,6,7]){
   const cells=layout(rear,north,south);
   if(cells.length+forts.length+14>world.maxBuildings)continue;
   const good=cells.filter(([depth,lateral])=>{
    const point=flank(depth,lateral),tile=point&&worldToCell(grid,point);
    return tile&&tile.buildable&&tile.walkable&&!tile.structureId&&!protectedTiles.has(tile)||forts.some(b=>same(b,point));
   }).length;
   const value=good-cells.length*1.35;
   if(value>best){best=value;state.castleLayout={rear,north,south};}
  }
 }
 if(!state.castleLayout)return;
 const {rear,north,south}=state.castleLayout,perimeter=layout(rear,north,south);
 const corridor=[];
 for(const side of [north,south]){
  const gateOptions=[-10,-9,-11,-8,-12,-6,-4].filter(d=>d>rear);
  const passage=gateOptions.find(d=>forts.some(b=>gates.includes(b.type)&&same(b,flank(d,side))))??gateOptions.find(d=>{
   const point=flank(d,side),tile=point&&worldToCell(grid,point);
   return tile?.walkable&&tile.buildable&&!tile.structureId&&!protectedTiles.has(tile);
  });
  if(passage!==undefined)corridor.push([passage,side]);
 }
 for(const [depth,lateral] of corridor){
  const point=flank(depth,lateral);
  if(!forts.some(b=>same(b,point)))build("gate-small",point,"perimeter-gate:"+lateral,priority-10);
 }
 for(const [depth,lateral] of perimeter){
  if(corridor.some(([d,l])=>d===depth&&l===lateral))continue;
  const point=flank(depth,lateral);
  if(!forts.some(b=>same(b,point)))build("wall-low",point,"perimeter:"+depth+":"+lateral,priority-13);
 }
 for(const backGate of forts.filter(b=>gates.includes(b.type)&&b!==gate&&!b.gateOpen)){
  if(!threat.level)offer({type:"gate",building:backGate.id},priority-9,"castle","open:"+backGate.id);
 }
}
