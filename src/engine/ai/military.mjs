import {canFight,canStrike,isRangedUnit} from "../unit-ai.ts";
import {buildingPlatform} from "../building-platforms.ts";
import {destinationCandidates,planMovementRoute,walkableSegment} from "../movement.ts";
import {worldToCell} from "../grid.ts";
import {isMiningTarget} from "../fortress-work.ts";
import {isSiegeMachine} from "../siege.ts";
import {armyRole,byDistance,center,distance,isFort,strength} from "./analysis.mjs";

const ids=units=>units.map(u=>u.id);
const busy=u=>!!(u.platformTravel||u.garrisonTargetId||u.moatWorkTargetId||u.miningTargetId||u.siegeJobId||u.siegeBuildRemaining);
const marching=u=>!!(u.attackMoveTarget||u.moveTarget||u.movementOrders?.length);
const idle=u=>!marching(u)&&!u.attackTargetId&&!busy(u);
const offset=(a,b,length)=>{const d=distance(a,b)||1;return {x:a.x+(b.x-a.x)*length/d,y:a.y+(b.y-a.y)*length/d};};
const navigable=(grid,p)=>worldToCell(grid,p)?.walkable?{x:p.x,y:p.y}:destinationCandidates(grid,p,4)[0];
const assaultSupport=u=>["laddermen","siege-tower"].includes(u.type)&&!u.siegeBuildRemaining;
const operationUnits=(w,op)=>op?.ids.map(id=>w.byId.get(id)).filter(u=>u&&(canFight(u)||assaultSupport(u)))??[];
const formation=(shape,face)=>({shape,face:{x:face.x,y:face.y}});
function movement(w,command,priority,units,point,shape,face){
 if(!units.length)return false;
 const p=navigable(w.grid,point);
 if(!p)return false;
 const origin=center(units);
 const direction=distance(face,p)<w.grid.tileWidth*2?{x:p.x+(p.x-origin.x)*.5,y:p.y+(p.y-origin.y)*.5}:{x:face.x,y:face.y};
 direction.x=Math.max(0,Math.min(w.grid.columns*w.grid.tileWidth-1,direction.x));
 direction.y=Math.max(0,Math.min(w.grid.rows*w.grid.tileHeight-1,direction.y));
 return w.submit({type:command,ids:ids(units),...p,formation:formation(shape,direction)},priority);
}

function defend(w,available,profile){
 const {threat,keep,lord,state,tick,buildings,grid}=w,ops=state.operations,old=ops.guard;
 if(threat.level===0){
  if(old){
   const troops=operationUnits(w,old).filter(u=>!busy(u)&&!u.garrisonId);
   if(troops.length)movement(w,"move",88,troops,old.home??keep,"square",keep);
   delete ops.guard;
  }
  return;
 }
 const target=threat.target,needed=Math.min(available.length,Math.max(2,Math.ceil(threat.foes.length*(1+profile.personality.defensiveness)+threat.level-2)));
 const eligible=new Set(available),earlier=operationUnits(w,old).filter(u=>!busy(u)&&!u.garrisonId&&eligible.has(u));
 const existing=new Set(earlier),free=available.filter(u=>!existing.has(u));
 free.sort(byDistance(threat.level>=4?lord:target));
 const troops=[...earlier,...free].slice(0,needed);
 for(const u of earlier)if(!troops.includes(u))movement(w,"move",85,[u],old.home??keep,"square",keep);
 if(troops.length){
  const ranged=troops.filter(isRangedUnit),melee=troops.filter(u=>!isRangedUnit(u));
  const anchor=threat.level===5?lord:keep;
  const perch=offset(target,anchor,Math.min(distance(target,anchor),Math.max(85,(ranged[0]?.attackRange??220)*.65)));
  const intercept=offset(target,anchor,Math.min(45,distance(target,anchor)));
  const changed=!old||old.target!==target.id||distance(target,old.point)>85;
  const refresh=(group,type,point,shape)=>movement(w,type,95,group.filter(u=>changed||!old.ids.includes(u.id)||idle(u)&&distance(u,point)>85),point,shape,target);
  refresh(melee,"attack-move",intercept,"defensive");
  refresh(ranged,"move",perch,"line");
  ops.guard={phase:"hold",ids:ids(troops),point:{x:target.x,y:target.y},target:target.id,
   home:old?.home??navigable(grid,offset(keep,w.enemy??target,155)),since:old?.since??tick,reason:"threat-"+threat.level};
 }
 for(const b of buildings.filter(b=>["dog-kennel","oil-cauldron","tar-pit"].includes(b.type)&&distance(b,target)<210)){
  w.submit({type:"special",building:b.id},90);
 }
}

function deployPlatforms(w,free){
 const {state,buildings,enemy,keep,threat,tick,units}=w,ops=state.operations;
 const target=threat.target??enemy;
 if(!target)return;
 const assigned=operationUnits(w,ops.platform).filter(u=>{
  if(u.platformTravel)return true;
  if(!u.garrisonId)return false;
  const roof=w.byId.get(u.garrisonId);
  if(!roof)return false;
  const exposed=threat.level>=3&&u.hp<u.maxHp*.40;
  const remote=threat.level>=2&&distance(u,target)>(u.attackRange??220)+140;
  if(!exposed&&!remote)return true;
  const replacement=remote&&!exposed?buildings.filter(b=>b!==roof&&buildingPlatform(b)&&distance(b,target)+150<distance(roof,target)).sort(byDistance(target))[0]:undefined;
  const platform=replacement&&buildingPlatform(replacement);
  const position=platform&&[...platform.cells].sort(byDistance(target))[0];
  if(position&&w.submit({type:"garrison",ids:[u.id],building:replacement.id,point:{x:position.x,y:position.y}},89))return true;
  const home=keep.campfire??keep;
  const safe=navigable(w.grid,offset(home,roof,115));
  if(exposed&&safe&&movement(w,"move",91,[u],safe,"dispersed",target))return false;
  return true;
 });
 if(assigned.length)ops.platform.ids=ids(assigned);else delete ops.platform;
 if(!enemy||assigned.length>=Math.max(2,Math.floor(units.length/7)))return;
 const options=buildings.map(b=>({b,platform:buildingPlatform(b)})).filter(({platform})=>platform?.cells.length);
 options.sort((a,b)=>distance(a.b,target)-distance(b.b,target));
 const candidates=free.filter(u=>isRangedUnit(u)&&!isSiegeMachine(u.type));
 if(!candidates.length)return;
 for(const {b,platform} of options.slice(0,3)){
  const occupied=new Set();
  for(const u of w.own)if(u.kind==="unit"&&(u.garrisonId===b.id||u.platformTravel?.buildingId===b.id)){
   const p=u.platformTravel?.destination??u;
   occupied.add(p.x+":"+p.y);
  }
  const slots=platform.cells.filter(p=>!occupied.has(p.x+":"+p.y)).sort(byDistance(target));
  const selected=[];
  for(const unit of candidates.sort(byDistance(b)).slice(0,Math.min(2,slots.length))){
   const point=slots.shift();
   if(w.submit({type:"garrison",ids:[unit.id],building:b.id,point:{x:point.x,y:point.y}},80))selected.push(unit);
  }
  if(selected.length){
   ops.platform={phase:"hold",ids:[...ids(assigned),...ids(selected)],since:tick,target:b.id,point:{x:b.x,y:b.y}};
   return;
  }
 }
}

function withdraw(w,op,troops,target,reason){
 const {grid,keep,tick}=w,safe=navigable(grid,offset(keep.campfire??keep,target,130));
 if(!safe)return false;
 let probes=w.settings?.routeProbes??2;
 const tested=new Map(),reachable=[];
 for(const unit of troops){
  if(busy(unit))continue;
  const origin=unit.garrisonId?(w.byId.has(unit.garrisonId)?buildingPlatform(w.byId.get(unit.garrisonId))?.approach:undefined):unit;
  if(!origin||!worldToCell(grid,origin)?.walkable)continue;
  const tile=worldToCell(grid,origin),key=tile.col+":"+tile.row;
  let route=tested.get(key);
  if(route===undefined){
   route=walkableSegment(grid,origin,safe);
   if(!route&&probes>0){probes--;route=!!planMovementRoute(grid,origin,safe,3500);}
   tested.set(key,route);
  }
  if(route)reachable.push(unit);
 }
 if(!movement(w,"move",96,reachable,safe,"dispersed",target))return false;
 Object.assign(op,{phase:"retreat",point:safe,since:tick,reason,ids:ids(reachable)});
 return true;
}

function raid(w,free,profile){
 const {state,tick,keep,enemy,threat,grid}=w,ops=state.operations,personality=profile.personality;
 if(!enemy)return;
 let op=ops.raid;
 const troops=operationUnits(w,op);
 if(op&&!troops.length){delete ops.raid;op=undefined;}
 if(!op){
  if(!["prepare","attack","siege"].includes(state.goal)||threat.level>=3)return;
  const sorted=free.filter(u=>canFight(u)&&u.type!=="miners"&&!assaultSupport(u)).sort(byDistance(keep));
  const reserve=Math.max(2,Math.ceil(sorted.length*(.12+personality.defensiveness*.12)));
  const expedition=[...sorted.slice(reserve),...free.filter(assaultSupport).slice(0,2)];
  if(expedition.length<Math.max(5,Math.round(13-personality.aggression*8)))return;
  const rally=navigable(grid,offset(keep,enemy,245));
  if(!rally||!movement(w,"move",66,expedition,rally,"square",enemy))return;
  const opposing=w.spatial.unitsNear(enemy,470).filter(u=>w.visible(u)&&canFight(u)&&distance(u,enemy)<470);
  ops.raid={phase:"rally",ids:ids(expedition),point:rally,since:tick,target:enemy.id,initial:strength(expedition),
   enemyInitial:strength(opposing),reason:"forces-assembled"};
  return;
 }
 const target=w.byId.get(op.target)??enemy,origin=center(troops);
 const nearest=w.spatial.unitsNear(origin,350).filter(u=>w.visible(u)&&canFight(u)&&distance(u,origin)<350);
 const localStrength=strength(nearest),current=strength(troops);
 const rangedExposed=troops.filter(u=>isRangedUnit(u)&&nearest.some(e=>distance(u,e)<80)).length;
 const enemyLoss=Math.max(0,(op.enemyInitial??localStrength)-localStrength);
 const support=troops.filter(u=>isSiegeMachine(u.type)&&!busy(u)).length;
 const losses=current<op.initial*(1-personality.retreatThreshold)&&localStrength+enemyLoss*.15>current*(.65+personality.riskTolerance)+support*20;
 const recall=threat.level===5&&distance(origin,keep)<600;
 if(op.phase!=="retreat"&&(recall||losses||rangedExposed>=3&&localStrength>current*1.25)){
  if(withdraw(w,op,troops,target,recall?"lord-threatened":losses?"losses-exceed-local-support":"ranged-units-exposed"))return;
 }
 const atPoint=troops.filter(u=>distance(u,op.point??keep)<155).length>=troops.length*.55;
 if(op.phase==="retreat"){
  if(atPoint||tick-op.since>220){delete ops.raid;state.attackAgain=tick+120;}
  return;
 }
 if(op.phase==="rally"&&(atPoint||tick-op.since>=100)){
  const objective=navigable(grid,offset(target,origin,260));
  if(objective&&movement(w,"attack-move",66,troops,objective,"column",target))Object.assign(op,{phase:"march",point:objective,since:tick});
  return;
 }
 if(op.phase==="march"&&(atPoint||nearest.length&&distance(origin,target)<420||tick-op.since>260)){
  Object.assign(op,{phase:"engage",since:tick});
 }
 if(op.phase!=="engage")return;
 // Siege and infantry share the operation. Only suitable units receive explicit building attacks.
 const forts=w.enemies.filter(b=>b.side===target.side&&b.fortificationKind!=="moat"&&b.fortificationKind!=="moat-plan"&&isFort(b)).sort(byDistance(origin));
 const structure=forts.find(b=>distance(b,origin)<630)??w.enemies.find(b=>b.side===target.side&&b.type==="keep");
 const engines=troops.filter(u=>isSiegeMachine(u.type)&&!busy(u)&&u.type!=="siege-tower");
 if(structure&&engines.length){
  const attack=engines.filter(u=>u.attackTargetId!==structure.id);
  if(attack.length)w.submit({type:"attack",ids:ids(attack),target:structure.id},69);
 }
 const assaultWall=forts.find(b=>["wall-low","wall-high"].includes(b.type)&&distance(b,origin)<315);
 if(assaultWall){
  const access=offset(assaultWall,origin,w.grid.tileWidth*1.35);
  const crew=troops.filter(assaultSupport);
  const approach=crew.filter(u=>idle(u)&&distance(u,assaultWall)>w.grid.tileWidth*1.9);
  if(approach.length)movement(w,"move",71,approach,access,"column",assaultWall);
  if(crew.some(u=>distance(u,assaultWall)<=w.grid.tileWidth*2)){
   const platform=buildingPlatform(assaultWall),point=platform&&[...platform.cells].sort(byDistance(origin))[0];
   const attacker=troops.find(u=>canFight(u)&&!u.garrisonId&&!busy(u)&&distance(u,assaultWall)<100);
   if(point&&attacker)w.submit({type:"garrison",ids:[attacker.id],building:assaultWall.id,point:{x:point.x,y:point.y}},74);
  }
 }
 const ready=troops.filter(u=>!isSiegeMachine(u.type)&&!assaultSupport(u)&&!busy(u)&&!u.garrisonId);
 const melee=ready.filter(u=>!isRangedUnit(u)),ranged=ready.filter(isRangedUnit);
 const face=nearest.sort(byDistance(origin))[0]??structure??target;
 const move=melee.filter(u=>idle(u));
 const cavalry=ready.filter(u=>idle(u)&&armyRole(u)==="cavalry");
 const line=move.filter(u=>w.settings?.adaptive===false||!cavalry.includes(u));
 if(line.length)movement(w,"attack-move",67,line,face,"line",face);
 if(cavalry.length&&w.settings?.adaptive!==false){
  const dx=face.x-origin.x,dy=face.y-origin.y,d=Math.hypot(dx,dy)||1;
  const flank={x:face.x+dy/d*105,y:face.y-dx/d*105};
  const go=cavalry.some(u=>distance(u,flank)<105)?face:flank;
  movement(w,"attack-move",68,cavalry,go,"column",face);
 }
 const fire=ranged.filter(u=>(w.settings?.adaptive===false||!cavalry.includes(u))&&idle(u)&&!canStrike(grid,u,face));
 if(fire.length)movement(w,"attack-move",66,fire,offset(face,origin,Math.max(90,Math.min(...fire.map(u=>u.attackRange??220))*.7)),"line",face);
 const miners=free.filter(u=>u.type==="miners"&&idle(u));
 const debris=forts.find(isMiningTarget);
 if(debris&&miners.length)w.submit({type:"attack",ids:ids(miners),target:debris.id},69);
 const stalled=troops.filter(u=>(u.movementFailures??0)>=4||(u.combatRouteAttempts??0)>=4).length;
 if(tick-op.since>=240&&stalled>=Math.max(1,troops.length*.5)){
  if(withdraw(w,op,troops,target,"blocked-approach"))return;
  const alternate=navigable(grid,{x:origin.x+(target.y-origin.y)*.18,y:origin.y-(target.x-origin.x)*.18});
  if(alternate&&op.replans!==1&&walkableSegment(grid,origin,alternate)&&movement(w,"move",67,troops.filter(u=>!busy(u)),alternate,"column",target)){
   Object.assign(op,{phase:"march",point:alternate,since:tick,replans:1,reason:"alternate-approach"});
  }else if(tick-op.since>600){
   const stopped=troops.filter(u=>!busy(u)&&!u.garrisonId);
   if(stopped.length)w.submit({type:"stop",ids:ids(stopped)},64);
   delete ops.raid;state.attackAgain=tick+150;
  }
 }else if(tick-op.since>=450&&!nearest.length&&distance(origin,target)>360)withdraw(w,op,troops,target,"no-reachable-contact");

}

export function planMilitary(w,profile){
 const {state,keep,enemy,units,threat,tick}=w,ops=state.operations;
 if(w.mode==="battle-ai"){
  const enemyUnits=w.allUnits.filter(u=>w.visible(u)&&u.type!=="lord");
  if(!enemyUnits.length)return;
  const ready=units.filter(idle);
  if(ready.length){
   const centroid=center(enemyUnits);
   const p={x:Number(centroid.x.toFixed(7)),y:Number(centroid.y.toFixed(7))};
   movement(w,"attack-move",65,ready,p,"square",p);
  }
  return;
 }
 if(!keep)return;
 const fighters=units.filter(u=>(canFight(u)||assaultSupport(u))&&!busy(u)&&!u.garrisonId);
 const assigned=(...roles)=>new Set(roles.flatMap(role=>ops[role]?.ids??[]));
 const reserved=assigned("raid","platform","scout");
 defend(w,fighters.filter(u=>!reserved.has(u.id)&&!isSiegeMachine(u.type)&&!assaultSupport(u)&&u.type!=="miners"),profile);
 const committed=assigned("guard","raid");
 if(w.mode==="ai-economy"||w.mode==="ai-castle"){
  return;
 }
 if(threat.level>0||tick>=180)deployPlatforms(w,fighters.filter(u=>!committed.has(u.id)&&idle(u)));
 const occupied=assigned("guard","platform","scout");
 if((state.attackAgain??0)<=tick)raid(w,fighters.filter(u=>!occupied.has(u.id)),profile);
 if(enemy&&threat.level===0&&state.goal==="prepare"&&!ops.raid&&!ops.scout){
  const scout=fighters.find(u=>armyRole(u)==="cavalry"&&!occupied.has(u.id)&&idle(u));
  const point=offset(enemy,keep,360);
  if(scout&&movement(w,"attack-move",60,[scout],point,"dispersed",enemy))ops.scout={phase:"march",ids:[scout.id],point,since:tick};
 }
 if(ops.scout&&(tick-ops.scout.since>150||!operationUnits(w,ops.scout).length))delete ops.scout;
}
