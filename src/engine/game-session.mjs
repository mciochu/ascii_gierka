import {projectileSample,projectileGround} from "./projectiles.ts";
import {stockpileAisle} from "./storage-layout.ts";
import {referenceLocalCells} from "./building-reference.ts";
import {spawnOnPlatform,platformSpec,cancelPlatformOrder,issuePlatformOrder,migrateLegacyKeepTravel} from "./building-platforms.ts";
import {advanceWorldFrame} from "./game-core.ts";
import {assignMoatWorkCore,issueGarrisonCore,releaseGarrisonCore,requestGarrisonExit,finishMoatWorkCore,assignMiningCore,isMiningTarget,cancelCrownTravel} from "./fortress-work.ts";
import {applyFortificationToTile,canPlaceFortification,completeMoatState,removeFortificationFromTile,setFortificationGate} from "./fortifications.ts";
import {activateSpecial} from "./special-actions.ts";
import {garrisonCapacity} from "./battle.ts";
import {isDiggableTerrain} from "./grid.ts";
import {attachConstruction,detachConstruction,spendConstruction,unitInsideFootprint,validateBuild,validateStorageExpansion,storageExpansionPoints,stockpilePassagesTouch,footprintsTouch,findProductionSource,constructionPattern,BUILD_BATCH_LIMIT} from "./construction.ts";
import {createScenarioGrid,DEFAULT_SCENARIO,scenarioStarts,scenarioHunting,validateScenario,isObserverScenario,BATTLE_ARMY,BATTLE_CENTER} from "../maps/session-scenarios.ts";
import {SIEGE_MACHINES,isSiegeMachine} from "./siege.ts";
import {advanceSessionAI,inspectAI} from "./ai/controller.mjs";
import {createAIState,validAIState} from "./ai/profiles.mjs";
import {orderMove,orderAttack,orderAttackMove,orderStop,orderStance} from "./orders.ts";
import {createBattleProjectile} from "./battle.ts";
import {createFireSystemState,serializeFireSystem} from "./fire-system.ts";
import {getFearDamageMultiplier,getPopularityModifiers,TAX_RULES,setWorksiteEnabled,simulationCampfire,restoreFactionCampfire} from "./simulation.ts";
import {specialSpec} from "./special-buildings.ts";
import {createFactionSimulation,advanceSimulation,assignAvailableWorkers,spendStoredResource,recruitFromCampfire,syncPopulationCounters,syncResourceCounters,loseVillager,releaseInvalidStorageReservations} from "./simulation.ts";
import {advanceCivilianWorld,arrangeCampfireResidents} from "./civilian-world.ts";
import {DEFAULT_STORAGE_CAPACITY,STORAGE_MODULE_CAPACITY,storageModuleCapacity,storageBuildCost,storageStacks,reconcileStorageSlots,expandStorage,storageUsedSlots,storageCommittedSlots,depositResource,tradeAtMarket,normalizeMarketThresholds,runMarketOrders,MARKET_TARGET_MAX} from "./logistics.ts";
import {buildingCost,recruitCost,repairCost,siegeCost,shortageMessage,multiplyCost} from "./action-costs.ts";
import {formationDestinations} from "./movement.ts";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES,productionCycle,productionBatch,marketQuote} from "./economy-rules.ts";
import {createWorldGrid,findGridPath,tileAt,worldToCell,worldPositionForCell} from "./grid.ts";
import {resolveFootprintPlacement,reserveBuildingFootprint,releaseBuildingFootprint,restorePlacement,buildingAllowedTerrainForId,keepCampfirePlacement,reserveKeepCampfire,releaseKeepCampfire,KEEP_CAMPFIRE_GAP} from "./placement.ts";
import {unitCombatStats} from "./warfare.ts";
import {constructionRules,constructionShortage} from "./construction-rules.ts";
import {MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS,canonicalBuildingId,createMatchStock} from "./game-definitions.ts";
import {CombatSpatialIndex,canStrike,isRangedUnit} from "./unit-ai.ts";
import {createResourceNodes} from "./resource-nodes.ts";

import {KEEP_FOOTPRINT,KEEP_HEIGHT} from "./building-geometry.ts";

const STEP=0.1, MAX_ORDERS=64;
const teamOf=side=>side===0?"player":side===1?"enemy":"faction:"+side;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const has=(obj,key)=>typeof key==="string"&&Object.hasOwn(obj,key);
const isBridge=e=>e.type==="bridge"||e.type==="drawbridge";
const sameCell=(a,b)=>a.gridCol===b.gridCol&&a.gridRow===b.gridRow;
const publicStock=Object.fromEntries(Object.keys(createMatchStock()).map(id=>[id,0]));
export class MatchError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(msg,status)=>{throw new MatchError(msg,status);};
const baseGrids=new Map();
function baseGridForMatch(scenario){
 const key=scenario.id+":"+scenario.size+":"+(scenario.participants??2)+":"+(scenario.terrainVersion??2);
 let base=baseGrids.get(key);
 if(base){baseGrids.delete(key);baseGrids.set(key,base);return base;}
 base=createScenarioGrid(scenario);
 while(baseGrids.size&&(baseGrids.size>=3||[...baseGrids.values()].reduce((n,g)=>n+g.tiles.length,0)+base.tiles.length>800000))baseGrids.delete(baseGrids.keys().next().value);
 baseGrids.set(key,base);return base;
}
function gridForMatch(scenario){const base=baseGridForMatch(scenario);return {...base,tiles:base.tiles.map(t=>({...t}))};}

// The same mutable entity state is used by the headless and rendered engine.
function bindHealth(e){
 Object.defineProperties(e,{hp:{get(){return this.health},set(v){this.health=v}},maxHp:{get(){return this.maxHealth},set(v){this.maxHealth=v}}});return e;
}
function coreEntity(e){
 e.team=teamOf(e.side);
 e.health=e.hp;e.maxHealth=e.maxHp;
 delete e.hp;delete e.maxHp;bindHealth(e);
 if(e.kind==="unit"){
  const stat=unitCombatStats(e.type);
  Object.assign(e,{unitClass:e.type,attackDamage:stat.damage,attackRange:stat.range,moveSpeed:stat.speed,stance:"defensive",combatOrder:Math.floor(e.y/25)*2048+Math.floor(e.x/25)});
  if(e.type==="lord")e.lordSide=e.team;
 }else{
  e.structureType=e.type;
  if(/^(wall-|gate-)/.test(e.type)||["crenellations","moat-plan","moat","bridge","drawbridge"].includes(e.type)){e.fortificationKind=e.type;e.gridCol=Math.floor(e.x/25);e.gridRow=Math.floor(e.y/25);}
  const spec=specialSpec(e.type);
  if(e.type==="stables"||e.type==="dog-kennel"){e.specialStock=spec.capacity??4;e.specialProgress=0;}
 }
 return e;
}
export function createGameSession(players,now=0,options={}){
 const scenario={...DEFAULT_SCENARIO,...options.scenario};
 if(scenario.id==="frontier-balanced"||scenario.id==="ai-castle")scenario.terrainVersion=options.checkpoint?.scenario?.terrainVersion??options.scenario?.terrainVersion??(options.checkpoint?1:2);
 if(Array.isArray(players))scenario.participants=players.length;
 validateScenario(scenario);
 const rules={...constructionRules(scenario),maxOrders:MAX_ORDERS};
 if(!Array.isArray(players)||(players.length<1||players.length>4)||players.some(p=>!p||typeof p.id!=="string"||!p.id)||new Set(players.map(p=>p.id)).size!==players.length)throw new MatchError("Wymaganych od jednego do czterech różnych uczestników.");
 const battle=scenario.id==="battle-ai";
 if(isObserverScenario(scenario.id)&&players.some(p=>p.controller!=="ai"))fail("Symulacja wymaga uczestników sterowanych przez AI.");
 const grid=gridForMatch(scenario),entities=new Map(),fireSystem=createFireSystemState(),projectiles=[];
 const point=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<grid.columns*grid.tileWidth&&y<grid.rows*grid.tileHeight;
 const sides=players.map((p,side)=>({side,id:p.id,nick:p.nick,controller:p.controller==="ai"?"ai":"human",eliminated:false,stock:createMatchStock(),population:12,housing:20,employed:0,connected:true,economy:null,marketOrders:{},nextMarketTick:50,buildHistory:[],...(p.controller==="ai"?{ai:createAIState(p.ai,battle?0:side)}:{})}));
 let serial=0,tick=0,elapsed=0,last=now,carry=0,winner=null,reason="",paused=false,phase="playing",routeCursor=0,projectileSerial=0;
 const nodes=createResourceNodes(grid),hunting=scenarioHunting(scenario);
 const gathering={
  available:(source,point)=>nodes.available(source,point,elapsed),
  find:(site,source)=>findProductionSource(grid,hunting,site.productionType,site,point=>nodes.available(source,point,elapsed)),
  harvest:(source,point)=>nodes.harvest(source,point,elapsed),
 };
 const find=id=>entities.get(id);
 const owned=(side,kind)=>[...entities.values()].filter(e=>e.side===side&&(!kind||e.kind===kind)&&e.hp>0);
 const objectCount=()=>entities.size+sides.reduce((n,s)=>n+(s.eliminated?0:s.economy?.villagers.length??0),0);
 const objectRoom=()=>objectCount()<rules.limits.objects;
 const unitRoom=side=>owned(side,"unit").length<rules.limits.units;
 const buildAllowance=(s,civilians)=>({
  side:s.side,team:teamOf(s.side),stock:availableStock(s),worksites:s.economy.worksites,paused,civilians,
  territory:rules.territory,limits:rules.limits,maxBuildings:rules.compactLimit,objectCount:objectCount()
 });
 function buildingAt(type,side,x,y,initial=false,validated){
  const r=MATCH_BUILDINGS[type],t=worldToCell(grid,{x,y});if(!t)return null;
  if(/^(wall-|gate-)/.test(type)||["crenellations","moat-plan","bridge","drawbridge"].includes(type)){
   if(!canPlaceFortification(grid,t.col,t.row,type)||(type==="moat-plan"&&!isDiggableTerrain(t.terrain)))return null;
   const bridge=type==="bridge"||type==="drawbridge",p=worldPositionForCell(grid,t.col,t.row);
   if(!p||[...entities.values()].some(e=>e.kind==="unit"&&e.health>0&&distance(e,p)<38||e.fortificationKind&&e.gridCol===t.col&&e.gridRow===t.row&&!(bridge&&e.fortificationKind==="moat")))return null;
   if(bridge&&![...entities.values()].some(e=>e.fortificationKind==="moat"&&e.gridCol===t.col&&e.gridRow===t.row))return null;
   const e=coreEntity({id:"e"+(++serial),side,kind:"building",type,...p,hp:r.hp,maxHp:r.hp,size:1,width:1,height:1,gateOpen:type==="drawbridge",gateAutoClose:true,workProgress:0});
   if(!applyFortificationToTile(grid,e))return null;entities.set(e.id,e);if(bridge){const moat=[...entities.values()].find(m=>m.fortificationKind==="moat"&&m.gridCol===t.col&&m.gridRow===t.row);if(moat)finishMoatWorkCore([...entities.values()],moat.id);}return e;
  }
  if(type==="stairs"&&!owned(side,"building").some(e=>(e.fortificationKind==="wall-high"||e.fortificationKind==="wall-low")&&distance(e,{x,y})<=grid.tileWidth*1.1))return null;
  const allowed=buildingAllowedTerrainForId(type)??(r.production&&PRODUCTION_RECIPES[r.production].source==="oasis"?"oasis":undefined);
  if(!initial&&!validated&&allowed&&t.terrain!==allowed)return null;
  const place=(col,row)=>{const f=resolveFootprintPlacement(grid,col,row,r,allowed);return f&&type==="keep"&&!keepCampfirePlacement(grid,f)?null:f;};
  let footprint=validated?.footprint??place(t.col,t.row);
  if(initial&&!footprint){
   for(let radius=1;radius<=20&&!footprint;radius++)for(let dy=-radius;dy<=radius&&!footprint;dy++)for(let dx=-radius;dx<=radius&&!footprint;dx++){
    if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
    footprint=place(t.col+dx,t.row+dy);
   }
  }
  if(!footprint)return null;
  if(!initial&&!validated&&unitInsideFootprint(grid,[...entities.values()],footprint))return null;
  const e={id:"e"+(++serial),side,kind:"building",type,x:footprint.center.x,y:footprint.center.y,hp:r.hp,maxHp:r.hp,size:r.size,width:r.width,height:r.height,passable:r.passable,output:r.production?PRODUCTION_RECIPES[r.production].output.resource:undefined,cooldown:0,progress:0,cycles:0,workers:0,gateOpen:false};
  if(!reserveBuildingFootprint(grid,e,footprint))return null;
  coreEntity(e);
  if(type==="keep"&&!reserveKeepCampfire(grid,e)){releaseBuildingFootprint(grid,e);return null;}
  entities.set(e.id,e);return e;
 }
 function spawn(type,side,origin,maxDistance=Infinity){
  const center=worldToCell(grid,origin);if(!center)return null;
  const occupied=new Set([...entities.values()].filter(e=>e.kind==="unit"&&e.hp>0).map(e=>Math.floor(e.x/25)+":"+Math.floor(e.y/25)));
  const preferred=origin.footprintLayout&&["barracks","mercenary-camp","engineer-guild","diggers-guild"].includes(origin.type)?referenceLocalCells(origin.footprintLayout).filter(c=>!c.blocked).map(c=>({col:origin.footprintCol+c.x,row:origin.footprintRow+c.y})):null;
  if(preferred){
   for(const {col,row} of preferred){const t=tileAt(grid,col,row),p=worldPositionForCell(grid,col,row);if(!t?.walkable||!p||occupied.has(col+":"+row)||distance(p,origin)>maxDistance)continue;
    const r=unitCombatStats(type),e={id:"e"+(++serial),side,kind:"unit",type,...p,hp:r.health,maxHp:r.health,size:1,cooldown:0,path:[],goal:null,target:null,repath:0};coreEntity(e);entities.set(e.id,e);return e;}
   return null;
  }
  for(let radius=1;radius<=12;radius++)for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
   const col=center.col+dx,row=center.row+dy,t=tileAt(grid,col,row);
   if(!t?.walkable||occupied.has(col+":"+row))continue;
   const p=worldPositionForCell(grid,col,row);
   if(distance(p,origin)>maxDistance)continue;
   const r=unitCombatStats(type);
   const e={id:"e"+(++serial),side,kind:"unit",type,...p,hp:r.health,maxHp:r.health,size:1,cooldown:0,path:[],goal:null,target:null,repath:0};
   coreEntity(e);entities.set(e.id,e);return e;
  }
  return null;
 }
 const economyOnly=scenario.id==="ai-economy",castleOnly=scenario.id==="ai-castle",stress=scenario.id==="ai-stress";
 if(!options.checkpoint&&(economyOnly||castleOnly||stress)){
  for(const s of sides){
   if(economyOnly)Object.assign(s.stock,{wood:155,stone:65,gold:220,apples:55});
   if(castleOnly)Object.assign(s.stock,{wood:320,stone:890,gold:420});
   if(stress)Object.assign(s.stock,{wood:450,stone:300,gold:700});
  }
 }
 // Scenario initial assets are applied once. All subsequent actions use game commands.
 if(!options.checkpoint)for(const {side} of sides){
  const {x,y,dir}=scenarioStarts(scenario)[side];
  const keep=buildingAt("keep",side,x,y,true);
  const barracks=!economyOnly&&buildingAt("barracks",side,x+dir*(castleOnly&&scenario.terrainVersion===2?300:-275),y-(castleOnly&&scenario.terrainVersion===2?410:275),true);
  if(!keep||!economyOnly&&!barracks)throw Error("Starting castle placement failed");
  buildingAt("hovel",side,x-dir*(castleOnly&&scenario.terrainVersion===2?230:150),y+125,true);
  buildingAt("apple-orchard",side,x+dir*325,y+275,true);
  buildingAt("woodcutter",side,x-dir*240,y+200,true);
  buildingAt("stockpile",side,x-dir*250,y-230,true);
  buildingAt("granary",side,x+dir*230,y-230,true);
  if(!economyOnly)buildingAt("armory",side,x+dir*(castleOnly&&scenario.terrainVersion===2?325:200),y+(castleOnly&&scenario.terrainVersion===2?95:245),true);
  const lord=spawn("lord",side,keep);
  if(!lord||!spawnOnPlatform(lord,keep,[...entities.values()]))throw Error("Starting lord platform placement failed");
  if(battle||stress){
   let i=0;
   const centerCol=Math.floor(x/25),centerRow=Math.floor(y/25);
   const fields=[];
   if(stress)for(let forward=13;forward<=38;forward++)for(let line=-12;line<=12;line++){
    const col=centerCol+dir*forward,row=centerRow+line,tile=tileAt(grid,col,row);
    if(tile?.walkable&&!tile.structureId&&!tile.fortificationId&&!tile.campfireOwner)fields.push(worldPositionForCell(grid,col,row));
   }
   for(const [type,count] of BATTLE_ARMY)for(let j=0;j<count;j++,i++){
    const col=Math.floor(BATTLE_CENTER.x/25)-dir*(22+Math.floor(i/20))-(dir<0?0:1),row=Math.floor(BATTLE_CENTER.y/25)-10+i%20;
    const p=stress?fields[i]:worldPositionForCell(grid,col,row),r=unitCombatStats(type);
    if(!p||!worldToCell(grid,p)?.walkable)throw Error("Battle deployment blocked");
    const e=coreEntity({id:"e"+(++serial),side,kind:"unit",type,...p,hp:r.health,maxHp:r.health,size:1,cooldown:0,path:[],goal:null,target:null,repath:0});
    e.stance="aggressive";entities.set(e.id,e);
   }
  }else if(!economyOnly){
   for(let i=0;i<5;i++)spawn("spearmen",side,barracks);
   for(let i=0;i<4;i++)spawn("archers",side,barracks);
  }
 }
 // The original economy is the only inventory/population authority for each faction.
 function storageDescriptor(e,capacity){return {id:e.id,x:e.x,y:e.y,width:e.footprintWidth??e.width,height:e.footprintHeight??e.height,capacity};}
 function syncStorageModules(s){
  for(const storage of s.economy.logistics.storages){
   const root=find(storage.id);if(!root)continue;
   const modules=[...entities.values()].filter(e=>e.side===s.side&&e.storageParentId===root.id);
   storage.modules=[storageDescriptor(root,storage.capacitySlots-modules.reduce((n,e)=>n+(e.storageModuleSlots??STORAGE_MODULE_CAPACITY),0)),...modules.map(e=>storageDescriptor(e,e.storageModuleSlots??STORAGE_MODULE_CAPACITY))];
   reconcileStorageSlots(storage);
  }
 }
 function storageRecord(e,inventory={}){
  const type=MATCH_BUILDINGS[e.type].storage,capacity=storageModuleCapacity(type);
  const storage={id:e.id,type,x:e.x,y:e.y,capacitySlots:capacity,layoutVersion:2,moduleCount:0,inventory};
  const modules=[e];
  // Retain scenario starting resources. Pre-existing starter stockpiles grow
  // physically before the first tick; human expansion is always manual.
  while(storageUsedSlots(storage)>storage.capacitySlots){
   let extension;
   const points=storageExpansionPoints(e,modules);
   // Prefer a compact 2×2 starter complex. No auto-placement during gameplay.
   points.sort((a,b)=>{const score=p=>{const x=p.x+(e.width%2?0:12.5),y=p.y+(e.height%2?0:12.5);return Math.hypot(x-e.x,y-e.y)-modules.filter(m=>Math.abs(x-m.x)===e.width*25&&y===m.y||Math.abs(y-m.y)===e.height*25&&x===m.x).length*100;};return score(a)-score(b);});
   for(const p of points){
    const t=worldToCell(grid,p);if(!t)continue;
    const footprint=resolveFootprintPlacement(grid,t.col,t.row,{width:e.footprintWidth,height:e.footprintHeight});
    if(!footprint||unitInsideFootprint(grid,[...entities.values()],footprint))continue;
    if(storage.type==="stockpile"&&!modules.some(m=>stockpilePassagesTouch(m,{footprintCol:footprint.col,footprintRow:footprint.row,footprintWidth:footprint.width,footprintHeight:footprint.height})))continue;
    const type=e.type+"-module",r=MATCH_BUILDINGS[type];
    const m=coreEntity({id:"e"+(++serial),side:e.side,kind:"building",type,...footprint.center,hp:r.hp,maxHp:r.hp,size:Math.max(footprint.width,footprint.height),width:footprint.width,height:footprint.height,storageParentId:e.id,storageModuleSlots:capacity});
    if(!reserveBuildingFootprint(grid,m,footprint))continue;entities.set(m.id,m);extension=m;break;
   }
   if(!extension){
    // Imported cramped maps retain starting goods without inventing placement.
    for(const m of modules.slice(1)){releaseBuildingFootprint(grid,m);entities.delete(m.id);}
    return {id:e.id,type,x:e.x,y:e.y,capacitySlots:DEFAULT_STORAGE_CAPACITY,moduleCount:0,inventory};
   }
   modules.push(extension);expandStorage(storage,capacity);
  }
  storage.modules=modules.map(m=>storageDescriptor(m,capacity));return storage;
 }
 function attachWorksite(s,e,source,initial=false){
  if(initial&&e.type==="hovel"){e.construction={housing:8};return;} // housing already provided at game start
  e.construction=attachConstruction(s.economy,e,e.type,source);
 }
 function refreshEconomy(s){
  const state=s.economy;
  syncStorageModules(s);
  s.stock.gold=state.gold;
  const buildings=owned(s.side,"building");
  s.stock.horse=buildings.reduce((n,b)=>n+(b.type==="stables"?b.specialStock??0:0),0);
  for(const id of Object.keys(RESOURCE_DEFINITIONS))s.stock[id]=0;
  for(const storage of state.logistics.storages)for(const [id,n] of Object.entries(storage.inventory))if(Object.hasOwn(RESOURCE_DEFINITIONS,id))s.stock[id]+=n;
  s.population=state.population;s.housing=state.housing;s.employed=state.population-state.unemployed;
  const sites=new Map(state.worksites.map(w=>[w.id,w]));
  for(const e of buildings){
   const site=sites.get(e.id);
   if(site){e.workers=site.workerIds.length;e.progress=site.productionProgress??0;e.waiting=site.waitingReason??"";e.output=site.outputVariant??e.output;}
  }
 }
 function debit(s,cost){
  for(const [id,n] of Object.entries(cost)){if(!n)continue;if(id==="gold")s.economy.gold=Math.max(0,s.economy.gold-n);else if(id==="horse"){let remaining=n;for(const b of owned(s.side,"building").filter(b=>b.type==="stables")){const used=Math.min(remaining,b.specialStock??0);b.specialStock-=used;remaining-=used;if(!remaining)break;}}else if(!spendStoredResource(s.economy,id,n))throw Error("Validated inventory spend failed");}
  refreshEconomy(s);
 }
 function availableStock(s){
  const stock={...s.stock};
  for(const storage of s.economy.logistics.storages)for(const reservation of Object.values(storage.reservations??{})){
   if(reservation.direction==="input")for(const item of reservation.items)stock[item.resource]-=item.amount;
  }
  return stock;
 }
 if(!options.checkpoint)for(const s of sides){
  const buildings=owned(s.side,"building"),keep=buildings.find(b=>b.type==="keep");
  const storages=buildings.filter(b=>MATCH_BUILDINGS[b.type].storage).map(e=>{
   const type=MATCH_BUILDINGS[e.type].storage;
   return storageRecord(e,Object.fromEntries(Object.entries(RESOURCE_DEFINITIONS).filter(([id,r])=>r.storage===type&&s.stock[id]>0).map(([id])=>[id,s.stock[id]])));
  });
  s.economy=createFactionSimulation(keep.campfire,12,20,s.stock.gold,storages);
  arrangeCampfireResidents(s.economy,grid,[...entities.values()]);
  for(const e of buildings)attachWorksite(s,e,MATCH_BUILDINGS[e.type].production?findProductionSource(grid,hunting,MATCH_BUILDINGS[e.type].production,e)??undefined:undefined,true);
  refreshEconomy(s);
 }
 if(options.checkpoint){
  restoreCheckpoint(options.checkpoint);
  for(const s of sides){
   const buildings=owned(s.side,"building");
   if(!buildings.some(e=>e.type==="keep"))s.economy.keepLost=true;
   for(const e of buildings)if(["well","water-pot","apothecary","stables"].includes(e.type)&&!s.economy.worksites.some(w=>w.id===e.id))attachWorksite(s,e,undefined);
   for(const site of s.economy.worksites){
    const source=site.productionType&&PRODUCTION_RECIPES[site.productionType].source;
    if(source==="forest"||source==="deer")site.sourceRequired=true;
   }
   releaseInvalidStorageReservations(s.economy);
   syncResourceCounters(s.economy);syncPopulationCounters(s.economy);refreshEconomy(s);
  }
 }
 function disconnectedModules(parent,except){
  if(!parent||parent.hp<=0)return [];
  const unseen=new Set(owned(parent.side,"building").filter(e=>e.storageParentId===parent.id&&e.id!==except));
  const connected=[parent];
  for(let i=0;i<connected.length;i++)for(const module of unseen){
   if(!footprintsTouch(connected[i],module))continue;
   unseen.delete(module);connected.push(module);
  }
  return [...unseen];
 }
 function detachBuilding(e){
  const s=sides[e.side];
  if(e.storageParentId){
   const storage=s.economy.logistics.storages.find(o=>o.id===e.storageParentId);
   if(storage){
    const disconnected=disconnectedModules(find(e.storageParentId),e.id);
    for(const module of disconnected){releaseBuildingFootprint(grid,module);entities.delete(module.id);}
    const removed=new Set([e.id,...disconnected.map(m=>m.id)]);
    // On combat destruction only, goods on the destroyed physical modules are lost.
    if(storage.layoutVersion===2&&!e.storageDemolished){for(const stack of storageStacks(storage))if(removed.has(stack.moduleId)){const left=(storage.inventory[stack.resource]??0)-stack.amount;if(left>1e-8)storage.inventory[stack.resource]=left;else delete storage.inventory[stack.resource];}}
    const count=1+disconnected.length,slots=[e,...disconnected].reduce((n,m)=>n+(m.storageModuleSlots??STORAGE_MODULE_CAPACITY),0);
    storage.capacitySlots=Math.max(storage.layoutVersion===2?storageModuleCapacity(storage.type):DEFAULT_STORAGE_CAPACITY,storage.capacitySlots-slots);storage.moduleCount=Math.max(0,storage.moduleCount-count);
    // A destroyed extension loses only goods exceeding the remaining capacity.
    // Shipments remain on their carriers and will reserve space again.
    if(storageCommittedSlots(storage)>storage.capacitySlots)delete storage.reservations;
    const inventory=storage.inventory;storage.inventory={};
    for(const resource of Object.keys(RESOURCE_DEFINITIONS))if(inventory[resource])depositResource(storage,resource,inventory[resource]);
   }
  }else if(e.construction?.storageId){
   for(const module of [...entities.values()].filter(o=>o.storageParentId===e.id)){releaseBuildingFootprint(grid,module);entities.delete(module.id);}
  }
  detachConstruction(s.economy,e.construction??{});
  releaseInvalidStorageReservations(s.economy);
  if(e.type==="keep")s.economy.keepLost=true;
  if(e.type==="market"&&!owned(s.side,"building").some(b=>b.type==="market"))s.marketOrders={};
  if(e.type==="quarry")for(const site of s.economy.worksites)if(site.oxTetherFor===e.id)site.oxTetherFor=null;
  s.buildHistory=(s.buildHistory??[]).filter(id=>id!==e.id&&entities.has(id));refreshEconomy(s);
 }
 function removeBuilding(building){
  const live=[...entities.values()];
  const deck=building.type==="moat"?live.find(e=>isBridge(e)&&sameCell(e,building)):undefined;
  if(deck){
   removeFortificationFromTile(grid,deck);
   entities.delete(deck.id);detachBuilding(deck);
  }
  building.hp=0;
  if(building.fortificationKind)removeFortificationFromTile(grid,building);else releaseBuildingFootprint(grid,building);
  releaseGarrisonCore(grid,live,building);
  finishMoatWorkCore(live,building.id);
  for(const unit of live)if(unit.miningTargetId===building.id)orderStop(unit);
  if(isBridge(building)&&!worldToCell(grid,building)?.walkable){
   const tile=worldToCell(grid,building);
   for(const unit of live)if(unit.kind==="unit"&&!unit.garrisonId&&worldToCell(grid,unit)===tile)unit.hp=0;
   for(const s of sides)for(const villager of [...s.economy.villagers]){
    if(worldToCell(grid,villager)===tile)loseVillager(s.economy,villager.id);
   }
  }
  entities.delete(building.id);detachBuilding(building);
 }
 function civiliansOnTile(tile){
  return sides.some(s=>!s.eliminated&&s.economy.villagers.some(v=>worldToCell(grid,v)===tile));
 }
 function expandWarehouse(s,parent,x,y){
  const storage=s.economy.logistics.storages.find(o=>o.id===parent?.id);
  if(!parent||parent.side!==s.side||!storage||parent.hp<=0)fail("Wymagany własny magazyn.",403);
  const civilians=sides.flatMap(p=>p.eliminated?[]:p.economy.villagers);
  const v=validateStorageExpansion(grid,[...entities.values()],buildAllowance(s,civilians),parent.id,x,y);
  if(!v.ok)fail(v.reason);
  const placement=v.footprint,type=storage.type+"-module",rule=MATCH_BUILDINGS[type];
  const e=coreEntity({id:"e"+(++serial),side:s.side,kind:"building",type,...placement.center,hp:rule.hp,maxHp:rule.hp,size:Math.max(placement.width,placement.height),width:placement.width,height:placement.height,storageParentId:parent.id,storageModuleSlots:storage.layoutVersion===2?storageModuleCapacity(storage.type):DEFAULT_STORAGE_CAPACITY});
  if(!reserveBuildingFootprint(grid,e,placement))fail("Pole zajęte.");
  if(!spendConstruction(s.economy,storageBuildCost(storage.type))){releaseBuildingFootprint(grid,e);fail("Brak surowców.");}
  e.storagePrice=storageBuildCost(storage.type);
  expandStorage(s.economy.logistics.storages.find(o=>o.id===parent.id),e.storageModuleSlots);entities.set(e.id,e);s.buildHistory.push(e.id);refreshEconomy(s);
 }
 function demolish(s,b,ratio){
  if(!b||b.side!==s.side||b.kind!=="building"||b.hp<=0||b.type==="keep")fail("Nie można rozebrać tej budowli.",403);
  if(b.type==="moat"&&[...entities.values()].some(e=>["bridge","drawbridge"].includes(e.type)&&e.gridCol===b.gridCol&&e.gridRow===b.gridRow))fail("Najpierw usuń most.");
  const storage=s.economy.logistics.storages.find(o=>o.id===b.id);
  if(storage&&(storageUsedSlots(storage)>0||owned(s.side,"building").some(e=>e.storageParentId===b.id)))fail("Najpierw opróżnij magazyn i usuń jego moduły.");
  if(storage&&storageCommittedSlots(storage)>0)fail("Poczekaj na zakończenie dostaw do magazynu.");
  const plan=structuredClone(s.economy.logistics);
  if(b.storageParentId){
   const parent=plan.storages.find(o=>o.id===b.storageParentId);
   if(disconnectedModules(find(b.storageParentId),b.id).length)fail("Najpierw usuń dalsze moduły magazynu.");
   const slots=b.storageModuleSlots??STORAGE_MODULE_CAPACITY;
   if(!parent||storageCommittedSlots(parent)>parent.capacitySlots-slots)fail("Najpierw opróżnij dodatkowe pola magazynu.");
   parent.capacitySlots-=slots;
  }
  const rule=b.storagePrice??(b.storageParentId&&![4,50,250].includes(b.storageModuleSlots)?{wood:40,stone:15,gold:0}:MATCH_BUILDINGS[b.type]),eligible=(s.buildHistory??[]).includes(b.id);
  if(eligible)for(const resource of ["wood","stone"]){
   let remaining=Math.floor(rule[resource]*ratio);
   for(const target of plan.storages)if(target.id!==b.id&&remaining>0)remaining-=depositResource(target,resource,remaining);
   if(remaining>0)fail("Brak miejsca na zwrot surowców.");
  }
  for(const target of plan.storages){const live=s.economy.logistics.storages.find(o=>o.id===target.id);if(live)live.inventory=target.inventory;}
  if(eligible)s.economy.gold+=Math.floor(rule.gold*ratio);
  b.storageDemolished=true;removeBuilding(b);
 }
 function undoWallBatch(s,last){
  const batch=s.buildHistory.map(find).filter(e=>e&&e.side===s.side&&e.buildBatch===last.buildBatch);
  const plan=structuredClone(s.economy.logistics);
  for(const resource of ["wood","stone"]){
   let remaining=batch.reduce((total,e)=>total+(buildingCost(e.type)?.[resource]??0),0);
   for(const storage of plan.storages)if(remaining>0)remaining-=depositResource(storage,resource,remaining);
   if(remaining>1e-8)fail("Brak miejsca na zwrot surowców całej budowy.");
  }
  for(const storage of plan.storages)s.economy.logistics.storages.find(o=>o.id===storage.id).inventory=storage.inventory;
  for(const building of batch)removeBuilding(building);
 }
 function finish(side,why){if(phase==="finished")return;phase="finished";winner=side;reason=why;paused=false;}
 function resolveOutcome(why){const survivors=sides.filter(s=>!s.eliminated);if(survivors.length===0||(sides.length>1&&survivors.length===1))finish(survivors[0]?.side??"draw",why);}
 function eliminate(side){const s=sides[side];if(!s||s.eliminated)return;s.eliminated=true;for(const e of entities.values())if(e.side===side)e.hp=0;}
 function surrender(side,why="Poddanie przeciwnika"){if(!Number.isInteger(side)||!sides[side])fail("Brak gracza.",403);if(phase!=="playing")return;eliminate(side);removeDead();resolveOutcome(why);}
 function setConnected(ids){
  for(const s of sides)s.connected=s.controller==="ai"||ids.includes(s.id);
  paused=phase==="playing"&&sides.some(s=>!s.eliminated&&!s.connected);
 }
 function launch(unit,target,damage,live){const p=createBattleProjectile(unit,target,damage,live,grid);p.id="p"+(++projectileSerial);p.sourceId=unit.id;projectiles.push(p);}
 const siegeCrew=machine=>(machine.siegeEngineerIds??[machine.siegeEngineerId]).map(find);
 function abandonSiegeBuild(machine){
  if(!(machine?.siegeBuildRemaining>0))return;
  for(const engineer of siegeCrew(machine))if(engineer?.siegeJobId===machine.id)engineer.siegeJobId=undefined;
  entities.delete(machine.id);
  for(let i=projectiles.length-1;i>=0;i--)if(projectiles[i].targetId===machine.id)projectiles.splice(i,1);
 }
 function advanceSiege(){
  for(const machine of entities.values())if(machine.siegeBuildRemaining>0&&machine.hp>0){
   const crew=siegeCrew(machine);
   if(!crew.length||crew.some(engineer=>!engineer||engineer.hp<=0)){abandonSiegeBuild(machine);continue;}
   machine.siegeBuildRemaining=Math.max(0,machine.siegeBuildRemaining-STEP);
   if(machine.siegeBuildRemaining<=1e-8){
    machine.siegeBuildRemaining=0;machine.siegeEngineerId=undefined;machine.siegeEngineerIds=undefined;
    for(const engineer of crew){engineer.siegeJobId=undefined;engineer.hp=0;}
   }
  }
  for(const engineer of entities.values())if(engineer.siegeJobId&&(!find(engineer.siegeJobId)||find(engineer.siegeJobId).hp<=0))engineer.siegeJobId=undefined;
 }
 function tickOnce(){
  tick++;elapsed+=STEP;advanceSiege();
  if(tick%600===0)nodes.prune(elapsed);
  for(const s of sides){
   if(s.eliminated||battle)continue;
   if(tick%20===1)for(const site of s.economy.worksites.filter(w=>w.oxTetherFor!==undefined)){if(!s.economy.worksites.some(w=>w.id===site.oxTetherFor&&w.productionType==="quarry")){const quarry=s.economy.worksites.filter(w=>w.productionType==="quarry"&&distance(w,site)<=150).sort((a,b)=>distance(a,site)-distance(b,site))[0];site.oxTetherFor=quarry?.id??null;}}
   const nextVillagerId=s.economy.nextVillagerId;
   const housing=s.economy.housing;
   const residents=s.economy.villagers.length;
   const freeObjects=Math.max(0,rules.limits.objects-objectCount());
   // Apply the arrival budget through the existing housing check, keeping the
   // ceiling at least as high as existing residents to avoid forced departures.
   s.economy.housing=Math.min(housing,Math.max(residents,Math.min(rules.limits.civilians,residents+freeObjects)));
   try{advanceSimulation(s.economy,STEP);}finally{s.economy.housing=housing;}
   if(s.economy.nextVillagerId!==nextVillagerId)arrangeCampfireResidents(s.economy,grid,[...entities.values()],v=>Number(v.id.replace("villager-",""))>=nextVillagerId);
   if(tick>=s.nextMarketTick){s.nextMarketTick=tick+50;if(owned(s.side,"building").some(e=>e.type==="market"))s.economy.gold=runMarketOrders(s.economy.logistics,s.economy.gold,s.marketOrders);}
   advanceCivilianWorld(s.economy,grid,STEP,{team:teamOf(s.side),entities:[...entities.values()],fireSystem,gathering});
   if(tick%10===s.side&&s.economy.villagers.some(v=>v.status==="idle")&&
      s.economy.worksites.some(w=>w.enabled!==false&&w.workerIds.length<w.requiredWorkers))assignAvailableWorkers(s.economy);
   syncPopulationCounters(s.economy);syncResourceCounters(s.economy);refreshEconomy(s);
  }
  const controllers=sides.filter(s=>s.ai&&!s.eliminated&&Object.values(s.ai.next).some(t=>t<=tick));
  if(controllers.length){
   const live=[...entities.values()].filter(e=>e.hp>0);
   const spatial=new CombatSpatialIndex(live),allUnits=live.filter(e=>e.kind==="unit");
   const first=Math.floor(tick/10)%controllers.length;
   for(let i=0;i<controllers.length;i++){
    const side=controllers[(first+i)%controllers.length];
    advanceSessionAI({tick,side,mode:scenario.id,scenario,grid,spatial,entities:live,allUnits,hunting,maxUnits:rules.limits.units,maxBuildings:rules.compactLimit??rules.limits.walls,territory:rules.territory,
     debug:options.aiDiagnostics,stock:availableStock(side),availableStock:()=>availableStock(side),
     fires:serializeFireSystem(fireSystem),sourceAvailable:(kind,p)=>nodes.available(kind,p,elapsed),
     execute:c=>{try{command(side.side,c);return {ok:true};}catch(error){if(error instanceof MatchError)return {ok:false,reason:error.message};throw error;}}
    },side.ai);
   }
  }
  const live=[...entities.values()],fearMultipliers=sides.map(s=>getFearDamageMultiplier(s.economy.fear));
  routeCursor=advanceWorldFrame({grid,entities:live,fireSystem,projectiles,tick,hooks:{
    launch:(unit,target,damage)=>launch(unit,target,damage,live),
    fearMultiplier:unit=>fearMultipliers[unit.side],
    gateOccupied:gate=>civiliansOnTile(worldToCell(grid,gate))
  }},STEP,routeCursor,{
    removeDefeated:()=>{}, // dead records are removed atomically after the frame
    completeMoat:e=>{
     const tile=worldToCell(grid,e);
     if(civiliansOnTile(tile)||live.some(u=>u.kind==="unit"&&u.health>0&&!u.garrisonId&&worldToCell(grid,u)===tile))return false;
     if(!completeMoatState(grid,e))return false;e.type="moat";e.structureType="moat";return true;
    },
    fillMoat:e=>{entities.delete(e.id);detachBuilding(e);const i=live.indexOf(e);if(i>=0)live.splice(i,1);}
  });
  for(const s of sides)refreshEconomy(s);
  for(const e of entities.values())if(e.kind==="building"&&e.hp<=0)removeBuilding(e);
  const deadLords=new Set([...entities.values()].filter(e=>e.type==="lord"&&e.hp<=0).map(e=>e.side));
  for(const side of deadLords)eliminate(side);
  removeDead();
  if(deadLords.size)resolveOutcome("Lord przeciwnika poległ.");
  if(battle){const alive=sides.map(s=>owned(s.side,"unit").filter(u=>u.type!=="lord"&&u.hp>0).length);if(alive.some(n=>n===0))finish(alive[0]===alive[1]?"draw":alive[0]>0?0:1,"Bitwa zakończona — rozbita armia.");else if(tick>=18000)finish("draw","Limit 30 minut symulacji.");}
 }
 function removeDead(){
  for(const e of entities.values())if(e.hp<=0){
   if(e.kind==="building")removeBuilding(e);
   else{
    if(e.siegeJobId)abandonSiegeBuild(find(e.siegeJobId));
    if(e.siegeBuildRemaining>0)abandonSiegeBuild(e);
    entities.delete(e.id);
   }
  }

 }
 function advance(timestamp,connectedIds){
  const dt=clamp((timestamp-last)/1000,0,1);last=Math.max(last,timestamp);
  setConnected(connectedIds);
  if(phase!=="playing"||paused){carry=0;return;}
  carry+=dt;
  for(let i=0;carry+1e-8>=STEP&&i<10&&phase==="playing";i++){carry=Math.max(0,carry-STEP);tickOnce();}
 }
 function command(side,c){
  if(phase!=="playing")fail("Mecz już się zakończył.",409);
  if(!c||typeof c!=="object"||Array.isArray(c))fail("Nieprawidłowy rozkaz.");
  const s=Number.isInteger(side)?sides[side]:undefined;if(!s||s.eliminated)fail("Brak aktywnego gracza.",403);
  if(c.type==="surrender"){surrender(side);return;}
  if(paused)fail("Oczekiwanie na połączenie przeciwnika.",409);
  if(["move","attack","stop","attack-move","patrol","stance","garrison","moat"].includes(c.type)){
   if(!Array.isArray(c.ids)||!c.ids.length||c.ids.length>Math.max(500,rules.limits.units)||c.ids.some(id=>typeof id!=="string"))fail("Nieprawidłowe jednostki.");
   const units=[...new Set(c.ids)].map(find);
   if(units.some(u=>!u||u.side!==side||u.kind!=="unit"||u.hp<=0))fail("Możesz sterować tylko własnym wojskiem.",403);
   if(c.type!=="stop"&&units.some(u=>u.siegeBuildRemaining>0||u.siegeJobId))fail("Jednostka zajęta budową machiny.");
   if((c.type==="move"||c.type==="attack-move"||c.type==="patrol")&&!point(c.x,c.y))fail("Cel poza mapą.");
   const target=c.type==="attack"?find(c.target):null;
   if(c.type==="attack"&&(!target||target.side===side||target.hp<=0||!new CombatSpatialIndex([...entities.values()]).visibleTo(grid,target,units[0].team)))fail("Nieprawidłowy cel ataku.");
   const live=[...entities.values()],stayOnGround=()=>{};
   if(c.type==="garrison"){const b=find(c.building);if(!b||!garrisonCapacity(b)||b.side!==side&&!["wall-high","wall-low"].includes(b.fortificationKind))fail("Nieprawidłowa fortyfikacja.");if(c.point!==undefined&&(!c.point||!point(c.point.x,c.point.y)||!platformSpec(b)))fail("Nieprawidłowy cel platformy.");if(platformSpec(b)){if(!issuePlatformOrder(grid,[...entities.values()],units,b,c.point))fail("Brak wolnej drogi lub miejsca na platformie.");return;}const result=issueGarrisonCore(grid,[...entities.values()],units,b,c.point);if(!units.some(u=>u.garrisonTargetId===b.id||u.garrisonId===b.id))fail(result);return;}
   if(c.type==="moat"){const b=find(c.building);if(!b||!["dig","fill"].includes(c.mode)||!units.map(u=>assignMoatWorkCore(grid,[...entities.values()],u,b,c.mode)).some(Boolean))fail("Brak dostępnej pracy przy fosie.");return;}
   if(c.type==="stance"&&!["stand-ground","defensive","aggressive"].includes(c.stance))fail("Nieprawidłowa postawa.");
   if(c.type==="attack"){
    let accepted=0;
    for(const u of units){
     if(isSiegeMachine(u.type)&&(target.kind!=="building"||u.type==="siege-tower"))continue;
     if(u.type==="miners"&&isMiningTarget(target)){if(assignMiningCore(grid,u,target))accepted++;continue;}
     if(u.garrisonEntryPoint||u.crownRoute?.length)continue;
     if((!u.garrisonId||!canStrike(grid,u,target))&&!requestGarrisonExit(grid,live,u))continue;
     orderAttack(grid,u,target,stayOnGround);accepted++;
    }
    if(!accepted)fail("Brak dostępnej drogi lub odpowiedniej jednostki do ataku.");
   }
   if(c.type==="stop"||c.type==="stance")for(const u of units){
    if(c.type==="stop"&&u.siegeJobId)abandonSiegeBuild(find(u.siegeJobId));
    if(c.type==="stop"&&u.siegeBuildRemaining>0){abandonSiegeBuild(u);continue;}
    if(u.platformTravel&&!cancelPlatformOrder(grid,u))continue;
    if(u.garrisonEntryPoint)continue;
    if(!u.garrisonExit)cancelCrownTravel(live,u);
    if(c.type==="stop")orderStop(u);else orderStance(u,c.stance);
   }
   if(c.type==="move"||c.type==="attack-move"||c.type==="patrol"){
    let accepted=0;
    if(c.formation!==undefined&&(!c.formation||!["square","line","column","dispersed","defensive"].includes(c.formation.shape)||
     !c.formation.face||!point(c.formation.face.x,c.formation.face.y)))fail("Nieprawidłowa formacja.");
    const role=u=>isSiegeMachine(u.type)?2:isRangedUnit(u)?1:0;
    for(const {unit,point} of formationDestinations(grid,units,c,c.formation,role)){
     if(!requestGarrisonExit(grid,live,unit))continue;
     if(c.type==="patrol"){
      const start={x:unit.x,y:unit.y};
      orderMove(unit,point.x,point.y,false,stayOnGround);
      orderMove(unit,start.x,start.y,true,stayOnGround);unit.patrol=true;
     }else if(c.type==="move")orderMove(unit,point.x,point.y,!!c.queued,stayOnGround);else orderAttackMove(unit,point,stayOnGround);
     accepted++;
    }
    if(!accepted)fail("Brak dostępnej drogi lub zejścia z fortyfikacji.");
   }
   return;
  }
  if(c.type==="set-tax"){
   if(s.economy.keepLost)fail("Wymagany własny donżon.");
   if(!has(TAX_RULES,c.tax))fail("Nieprawidłowy poziom podatku.");s.economy.tax=c.tax;return;
  }
  if(c.type==="set-ration"){
   if(![0,0.5,1,1.5,2].includes(c.ration))fail("Nieprawidłowe racje.");s.economy.ration=c.ration;return;
  }
  if(c.type==="set-food-enabled"){
   const b=find(c.building);if(!b||b.side!==side||b.type!=="granary")fail("Wymagany własny spichlerz.",403);
   if(!["apples","meat","cheese","bread"].includes(c.resource)||typeof c.enabled!=="boolean")fail("Nieprawidłowy rodzaj żywności.");
   const disabled=new Set(s.economy.logistics.foodDisabled??[]);if(c.enabled)disabled.delete(c.resource);else disabled.add(c.resource);s.economy.logistics.foodDisabled=[...disabled].sort();syncResourceCounters(s.economy);return;
  }
  if(c.type==="set-worksite"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||!s.economy.worksites.some(w=>w.id===b.id))fail("Wymagane własne miejsce pracy.",403);
   if(typeof c.enabled!=="boolean")fail("Nieprawidłowy stan pracy.");setWorksiteEnabled(s.economy,b.id,c.enabled);
   if(b.type==="stables")b.productionPaused=!c.enabled;
   releaseInvalidStorageReservations(s.economy);refreshEconomy(s);return;
  }
  if(c.type==="set-market-order"){
   const b=find(c.building);if(!b||b.side!==side||b.type!=="market")fail("Wymagany własny rynek.",403);
   if(!has(RESOURCE_DEFINITIONS,c.resource)||!RESOURCE_DEFINITIONS[c.resource].buyPrice)fail("Nieprawidłowy towar.");
   const valid=n=>n===undefined||Number.isInteger(n)&&n>=0&&n<=MARKET_TARGET_MAX;
   if(!valid(c.buy)||!valid(c.sell)||(c.buy!==undefined&&c.sell!==undefined&&c.sell<c.buy))fail("Nieprawidłowe progi handlu.");
   s.marketOrders=normalizeMarketThresholds({...s.marketOrders,[c.resource]:{buy:c.buy,sell:c.sell}});return;
  }
  if(c.type==="release-garrison"){
   const b=find(c.building);if(!b||b.side!==side||!garrisonCapacity(b))fail("Wymagana własna fortyfikacja.",403);
   const live=[...entities.values()],crew=live.filter(u=>u.garrisonId===b.id&&u.side===side);
   if(!crew.map(u=>requestGarrisonExit(grid,live,u)).some(Boolean))fail("Brak załogi lub dostępnego zejścia.");
   return;
  }
  if(c.type==="construct-siege"){
   const engineer=find(c.engineer);if(!engineer||engineer.side!==side||engineer.type!=="engineers"||engineer.hp<=0)fail("Wymagany własny inżynier.",403);
   if(engineer.garrisonId||engineer.garrisonTargetId||engineer.siegeJobId||!isSiegeMachine(c.machine))fail("Nieprawidłowa budowa machiny.");
   if(!unitRoom(side))fail("Limit jednostek.");
   if(!objectRoom())fail("Wspólny limit obiektów sesji.");
   const spec=SIEGE_MACHINES[c.machine];
   const assistants=owned(side,"unit").filter(u=>u!==engineer&&u.type==="engineers"&&!u.siegeJobId&&!u.garrisonId&&!u.garrisonTargetId&&distance(u,engineer)<=100)
    .sort((a,b)=>distance(a,engineer)-distance(b,engineer)||a.id.localeCompare(b.id));
   const crew=[engineer,...assistants].slice(0,spec.crew);
   if(crew.length<spec.crew)fail("Wymagana liczba inżynierów w pobliżu: "+spec.crew+".");
   const shortage=shortageMessage(siegeCost(c.machine),availableStock(s));if(shortage)fail(shortage);
   const machine=spawn(c.machine,side,engineer,75);if(!machine)fail("Brak miejsca na machinę przy inżynierze.");
   if(!spendConstruction(s.economy,spec)){entities.delete(machine.id);fail("Brak surowców.");}
   for(const builder of crew){orderStop(builder);builder.siegeJobId=machine.id;}
   machine.siegeBuildRemaining=spec.seconds;machine.siegeEngineerIds=crew.map(builder=>builder.id);refreshEconomy(s);return;
  }
  if(c.type==="expand-storage"){expandWarehouse(s,find(c.building),c.x,c.y);return;}
  if(c.type==="undo-build"){
   const id=s.buildHistory?.at(-1),building=id&&find(id);
   if(!building)fail("Brak budowy do cofnięcia.");
   if(building.buildBatch)undoWallBatch(s,building);
   else demolish(s,building,1);
   return;
  }
  if(c.type==="build-line"){
   if(!["wall-high","wall-low","crenellations","moat-plan"].includes(c.building))fail("Niedozwolony typ ciągu budowli.");
   const pattern=c.pattern??"line";
   if(!["line","perimeter","double-perimeter","area"].includes(pattern)||pattern==="area"&&c.building!=="moat-plan")fail("Niedozwolony kształt budowy.");
   const points=constructionPattern(grid,c.start,c.end,pattern);
   if(!points.length)fail("Nieprawidłowy ciąg budowli.");
   if(points.length>BUILD_BATCH_LIMIT)fail("Plan przekracza limit "+BUILD_BATCH_LIMIT+" pól.");
   if(c.atomic===true){
    const civilians=sides.flatMap(p=>p.eliminated?[]:p.economy.villagers);
    const own=buildAllowance(s,civilians);
    const cost=multiplyCost(buildingCost(c.building),points.length);
    const shortage=shortageMessage(cost,own.stock);if(shortage)fail(shortage);
    const live=[...entities.values()];
    const planned=points.map(point=>{
     const result=validateBuild(grid,live,own,hunting,c.building,point.x,point.y);
     if(!result.ok)fail(result.reason);
     return result;
    });
    const newSegments=planned.filter(p=>!p.upgradeId);
    const limit=constructionShortage(own,owned(side,"building").map(b=>b.type),c.building,newSegments.length);
    if(limit&&newSegments.length)fail(limit);

    const previousSerial=serial,placed=[];
    const originalTiles=newSegments.map(({point})=>{
     const tile=worldToCell(grid,point);
     return [tile.row*grid.columns+tile.col,{...tile}];
    });
    const rollback=()=>{
     for(const [index,tile] of originalTiles)grid.tiles[index]=tile;
     for(const e of placed)entities.delete(e.id);
     serial=previousSerial;
    };
    for(const result of newSegments){
     const building=buildingAt(c.building,side,result.point.x,result.point.y,false,result);
     if(!building){rollback();fail("Nie można wznosić całej konstrukcji.");}
     placed.push(building);
    }
    if(!spendConstruction(s.economy,cost)){
     rollback();fail("Brak surowców.");
    }
    for(const result of planned)if(result.upgradeId)find(result.upgradeId).crenellated=true;
    for(const building of placed){
     if(c.building==="wall-low"||c.building==="wall-high")building.buildBatch=placed[0].id;
     s.buildHistory.push(building.id);
    }
    refreshEconomy(s);return;
   }
   let placed=0,firstError;for(const p of points){try{command(side,{type:"build",building:c.building,...p});placed++;}catch(e){if(!(e instanceof MatchError))throw e;firstError=e;break;}}
   if(!placed)throw firstError;return;
  }
  if(c.type==="build"){
   const type=canonicalBuildingId(c.building);
   const civilians=sides.flatMap(p=>p.eliminated?[]:p.economy.villagers);
   const placement=validateBuild(grid,[...entities.values()],buildAllowance(s,civilians),hunting,type,c.x,c.y);
   if(!placement.ok)fail(placement.reason);
   const price=buildingCost(type);
   if(placement.upgradeId){
    if(!spendConstruction(s.economy,price))fail("Brak surowców.");
    find(placement.upgradeId).crenellated=true;
    refreshEconomy(s);return;
   }
   const e=buildingAt(type,side,placement.point.x,placement.point.y,false,placement);if(!e)fail("Pole zajęte lub niedostępne.");
   if(!spendConstruction(s.economy,price)){if(e.fortificationKind)removeFortificationFromTile(grid,e);else releaseBuildingFootprint(grid,e);entities.delete(e.id);fail("Brak surowców.");}
   if(MATCH_BUILDINGS[type]?.storage)e.storagePrice=price;
   attachWorksite(s,e,placement?.source);s.buildHistory.push(e.id);refreshEconomy(s);return;
  }
  if(c.type==="recruit"){
   if(c.quantity!==undefined&&(!Number.isInteger(c.quantity)||c.quantity<1||c.quantity>64))fail("Nieprawidłowa liczba jednostek.");
   if(c.quantity>1){let recruited=0,error;for(let i=0;i<c.quantity;i++){try{command(side,{...c,quantity:1});recruited++;}catch(e){if(!(e instanceof MatchError))throw e;error=e;break;}}if(!recruited)throw error;return;}
   if(!has(MATCH_UNITS,c.unit))fail("Nieznany typ jednostki.");
   const recipe=MATCH_UNITS[c.unit],b=find(c.building);
   if(!b||b.side!==side||b.kind!=="building"||b.hp<=0||MATCH_BUILDINGS[b.type]?.source!==recipe.source)fail("Wymagany własny budynek rekrutacji.",403);
   if(!unitRoom(side))fail("Limit jednostek.");
   const price=recruitCost(c.unit),shortage=shortageMessage(price,availableStock(s));if(shortage)fail(shortage);
   if(s.population-s.employed<1)fail("Brak wolnych mieszkańców.");
   if(!s.economy.villagers.some(v=>v.status==="idle"))fail("Brak wolnego mieszkańca przy ognisku.");
   const recruited=spawn(c.unit,side,b);if(!recruited)fail("Brak miejsca przy budynku.");
   if(!recruitFromCampfire(s.economy)){entities.delete(recruited.id);fail("Brak wolnego mieszkańca przy ognisku.");}debit(s,price);return;
  }
  if(c.type==="output"){
   const b=find(c.building);
   if(!b||b.side!==side||!OUTPUT_VARIANTS[b.type]?.includes(c.resource))fail("Nieprawidłowy warsztat lub produkt.",403);
   b.output=c.resource;const site=s.economy.worksites.find(w=>w.id===b.id);if(site)site.outputVariant=c.resource;return;
  }
  if(c.type==="special"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building")fail("Wymagany własny budynek.",403);
   const result=activateSpecial(grid,[...entities.values()],fireSystem,b,{launch:(unit,target,damage)=>launch(unit,target,damage,[...entities.values()]),spendPitch:()=>spendStoredResource(s.economy,"pitch",1),spawnDog:(building)=>unitRoom(side)&&objectRoom()?spawn("dogs",side,building):undefined});if(!result.ok)fail(result.message);refreshEconomy(s);return;
  }
  if(c.type==="gate"){
   const b=find(c.building);if(!b||b.side!==side||!(b.type.startsWith("gate-")||b.type==="drawbridge"))fail("Wymagana własna brama.",403);
   const tile=worldToCell(grid,b);
   if(b.gateOpen&&(civiliansOnTile(tile)||[...entities.values()].some(e=>e.kind==="unit"&&e.hp>0&&worldToCell(grid,e)===tile)))fail("Brama jest zajęta.");
   setFortificationGate(grid,b,!b.gateOpen);return;
  }
  if(c.type==="trade"){
   const b=find(c.building),r=RESOURCE_DEFINITIONS[c.resource];
   if(!b||b.side!==side||b.type!=="market"||!has(RESOURCE_DEFINITIONS,c.resource)||!r||!["buy","sell"].includes(c.direction)||![1,5].includes(c.quantity)||!r.buyPrice||!r.sellPrice)fail("Nieprawidłowa transakcja.");
   const result=tradeAtMarket(s.economy.logistics,s.economy.gold,c.resource,c.quantity,c.direction);
   if(!result.ok)fail(result.message);s.economy.gold=result.gold;syncResourceCounters(s.economy);refreshEconomy(s);return;
  }
  if(c.type==="repair"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||b.hp<=0||b.hp>=b.maxHp)fail("Nieprawidłowa naprawa.");
   if([...entities.values()].some(e=>e.side!==side&&e.kind==="unit"&&e.hp>0&&distance(e,b)<150))fail("Odpędź przeciwnika przed naprawą.");
   const cost=repairCost(b.type,b.hp,b.maxHp);
   if(!cost)fail("Nieprawidłowa naprawa.");const {wood,stone,gold}=cost;
   const shortage=shortageMessage(cost,availableStock(s));if(shortage)fail(shortage);
   debit(s,{wood,stone,gold});b.hp=b.maxHp;return;
  }
  if(c.type==="demolish"){demolish(s,find(c.building),0.5);return;}
  fail("Nieznany rozkaz.");
 }
 const reportCache=new Map();
 function economyReport(s){
  const state=s.economy,key=[Math.floor(tick/10),state.tax,state.ration,state.population,state.food,state.gold,state.blessedShare,state.fear,state.keepLost].join(":");
  let cached=reportCache.get(s.side);if(cached?.key!==key){cached={key,modifiers:getPopularityModifiers(structuredClone(state))};reportCache.set(s.side,cached);}
  return {modifiers:{...cached.modifiers},monthlyHistory:structuredClone(state.monthlyHistory??[]),fear:state.fear,blessedShare:state.blessedShare,foodTypes:state.foodTypes,unemployed:state.unemployed,spawnProgress:state.spawnProgress,campfire:{...simulationCampfire(state)}};
 }
 function snapshot(side){
  if(!Number.isInteger(side)||!sides[side])fail("Brak gracza.",403);
  const index=new CombatSpatialIndex([...entities.values()]);
  const team=teamOf(side),teamSide=side;
  const visible=[...entities.values()].filter(e=>e.hp>0&&(isObserverScenario(scenario.id)||index.visibleTo(grid,e,team)));
  const visibleIds=new Set(visible.map(e=>e.id));
  return {scenario:{...scenario},tick,elapsed,phase,winner,reason,paused,self:side,objectCount:objectCount(),players:sides.map(s=>({side:s.side,nick:s.nick,eliminated:s.eliminated,controller:s.controller,stock:{...(s.side===side?s.stock:publicStock)},population:s.side===side?s.population:0,housing:s.side===side?s.housing:0,employed:s.side===side?s.employed:0,connected:s.connected,popularity:s.side===side?s.economy.popularity:0,month:s.economy.month,...(s.side===side?{economy:{report:economyReport(s),foodDisabled:s.economy.logistics.foodDisabled??[],tax:s.economy.tax,ration:s.economy.ration,marketOrders:structuredClone(s.marketOrders),worksites:s.economy.worksites.map(w=>({id:w.id,enabled:w.enabled!==false,productionType:w.productionType,x:w.x,y:w.y,workers:w.workerIds.length,requiredWorkers:w.requiredWorkers,progress:w.productionProgress??0,waiting:w.waitingReason??"",inputBuffer:{...w.inputBuffer},pendingOutputs:w.pendingOutputs?.map(o=>({...o})),activeOutputVariant:w.activeOutputVariant,oxTetherFor:w.oxTetherFor})),storages:s.economy.logistics.storages.map(w=>({id:w.id,capacitySlots:w.capacitySlots,usedSlots:storageUsedSlots(w),committedSlots:storageCommittedSlots(w),layoutVersion:w.layoutVersion,modules:w.modules?.map(m=>({...m})),stacks:storageStacks(w),inventory:{...w.inventory}}))}}:{})})),
   projectiles:projectiles.filter(p=>visibleIds.has(p.sourceId)&&visibleIds.has(p.targetId)).map(p=>{const target=find(p.targetId),v=projectileSample(grid,p,target);return {id:p.id,x:v.x,y:v.y,heightZ:v.z-projectileGround(grid,v),worldZ:v.z,progress:Math.max(0,Math.min(1,p.elapsed/Math.max(.001,p.duration))),vx:v.vx,vy:v.vy,vz:v.vz,kind:p.kind??"arrow",angle:Math.atan2(v.vy,v.vx),incendiary:!!p.incendiary};}),
   fires:serializeFireSystem(fireSystem),
   civilians:sides.filter(s=>!s.eliminated).flatMap(s=>s.economy.villagers.map(v=>({id:s.side+"-"+v.id,side:s.side,x:v.x,y:v.y,status:v.status,role:v.role,cargo:!!v.cargo?.length,cargoResource:v.cargo?.[0]?.resource,ox:s.economy.worksites.some(w=>w.id===v.worksiteId&&!!w.oxTetherFor)}))),
   entities:visible.map(({id,side,kind,type,x,y,hp,maxHp,size,width,height,footprintLayout,campfire,output,attackTargetId,gateOpen,progress,workers,waiting,garrisonId,platformId,heightZ,crenellated,workProgress,specialStock,storageParentId,storageModuleSlots,siegeBuildRemaining,siegeJobId,miningTargetId,miningProgress,crownRoute,movementOrders})=>({id,side,kind,type,x,y,hp,maxHp,size,width,height,footprintLayout,campfire,target:visibleIds.has(attackTargetId)?attackTargetId:undefined,gateOpen,garrisonId,platformId,heightZ,crenellated,workProgress,storageParentId,storageModuleSlots,siegeBuildRemaining,...(side===teamSide?{output,progress,workers,waiting,specialStock,siegeJobId}:{}),miningTargetId:side===teamSide?miningTargetId:undefined,miningProgress:side===teamSide?miningProgress:undefined,crownRemaining:side===teamSide?crownRoute?.length:undefined,...(side===teamSide&&movementOrders?.length?{waypoints:movementOrders.map(p=>({x:p.x,y:p.y}))}:{})}))};
 }
 function checkpoint(){
  const base=baseGridForMatch(scenario),tileKeys=["terrain","elevation","walkable","buildable","naturalWalkable","naturalBuildable","structureId","fortificationId","structureHeight","campfireOwner","keepEntranceId"];
  const changes=[];for(let i=0;i<grid.tiles.length;i++)if(tileKeys.some(k=>grid.tiles[i][k]!==base.tiles[i][k]))changes.push([i,{...grid.tiles[i]}]);
  return structuredClone({version:1,scenario,rules,tick,elapsed,carry,winner,reason,phase,routeCursor,serial,projectileSerial,changes,naturalResources:nodes.checkpoint(elapsed),
    sides:sides.map(s=>({...s,campfire:simulationCampfire(s.economy)})),entities:[...entities.values()],projectiles,fire:{spreadTick:fireSystem.spreadTick,cells:serializeFireSystem(fireSystem)}});
 }
 function restoreCheckpoint(raw){
  const cp=validateCheckpoint(raw,scenario);
  nodes.restore(cp.naturalResources);
  for(const [i,tile] of cp.changes)grid.tiles[i]=tile;
  entities.clear();for(const e of cp.entities)entities.set(e.id,bindHealth(e));
  for(const e of entities.values())if(e.garrisonId&&!e.garrisonType)e.garrisonType=entities.get(e.garrisonId)?.structureType;
  for(let i=0;i<sides.length;i++){
   const record=cp.sides[i];Object.assign(sides[i],record);sides[i].buildHistory??=[];delete sides[i].campfire;
   if(sides[i].controller==="ai")sides[i].ai=record.ai??createAIState();
   else delete sides[i].ai;
   restoreFactionCampfire(sides[i].economy,record.campfire);
  }
  // Legacy saves used a 5x5 keep. Move only that building to the nearest
  // legal footprint if there is space; never delete units or neighbours.
  const occupied=new Set([...entities.values()].filter(e=>e.kind==="unit"&&!e.garrisonId&&e.health>0).concat(sides.flatMap(s=>s.economy.villagers)).map(e=>{const t=worldToCell(grid,e);return t?t.col+":"+t.row:"";}));
  for(const b of entities.values()){
   if(b.type!=="keep"||b.health<=0)continue;
   if(b.footprintWidth!==KEEP_FOOTPRINT.width||b.footprintHeight!==KEEP_FOOTPRINT.height){
    const old={col:b.footprintCol,row:b.footprintRow,width:b.footprintWidth,height:b.footprintHeight};
    const anchor=worldToCell(grid,b);
    releaseBuildingFootprint(grid,b);
    let next;
    if(anchor)for(let radius=0;radius<=24&&!next;radius++)for(let dy=-radius;dy<=radius&&!next;dy++)for(let dx=-radius;dx<=radius&&!next;dx++){
     if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
     const f=resolveFootprintPlacement(grid,anchor.col+dx,anchor.row+dy,KEEP_FOOTPRINT);
     if(f&&tileAt(grid,f.col+3,f.row+f.height)?.walkable&&!f.cells.some(c=>occupied.has(c.col+":"+c.row)))next=f;
    }
    // A heavily built legacy estate may not fit 8x8 safely. Keep its saved
    // footprint, rendered from the same spatial model at the saved size.
    const f=next??restorePlacement(grid,old.col,old.row,old);
    if(!f||!reserveBuildingFootprint(grid,b,f))fail("Nie można bezpiecznie odtworzyć donżonu z zapisu.");
    if(next){
     const dx=f.center.x-b.x,dy=f.center.y-b.y;
     b.x=f.center.x;b.y=f.center.y;b.width=f.width;b.height=f.height;b.size=Math.max(f.width,f.height);
     for(const u of entities.values())if(u.garrisonId===b.id){u.x+=dx;u.y+=dy;}
    }
   }
   const camp=sides[b.side].economy;
   const fireTile=b.campfire&&worldToCell(grid,b.campfire);
   const validOld=fireTile?.campfireOwner===b.id;
   const oldGap=validOld?Math.round(b.campfire.y/grid.tileHeight)-1-b.footprintRow-b.footprintHeight:undefined;
   if(!validOld||oldGap!==KEEP_CAMPFIRE_GAP){
    releaseKeepCampfire(grid,b);
    // Old settlements may already contain a building in this courtyard.
    // Never overwrite one or delete saved residents just to force a new layout.
    const desired=keepCampfirePlacement(grid,{col:b.footprintCol,row:b.footprintRow,width:b.footprintWidth,height:b.footprintHeight});
    const soldiers=[...entities.values()].filter(e=>e.kind==="unit"&&!e.garrisonId&&e.health>0);
    if(desired&&!desired.cells.some(c=>soldiers.some(e=>worldToCell(grid,e)===tileAt(grid,c.col,c.row)))&&reserveKeepCampfire(grid,b)){
      restoreFactionCampfire(camp,b.campfire);
      arrangeCampfireResidents(camp,grid,soldiers,v=>v.status==="idle"||desired.cells.some(c=>worldToCell(grid,v)===tileAt(grid,c.col,c.row)));
      for(const v of camp.villagers)if(v.status==="returning-to-campfire"){v.moveTarget=undefined;v.movementQueue=[];}
    }else if(validOld&&reserveKeepCampfire(grid,b,oldGap))restoreFactionCampfire(camp,b.campfire);
   }else restoreFactionCampfire(camp,b.campfire);
   for(let dy=0;dy<b.footprintHeight;dy++)for(let dx=0;dx<b.footprintWidth;dx++){
    const t=tileAt(grid,b.footprintCol+dx,b.footprintRow+dy);if(t?.structureId===b.id)t.structureHeight=KEEP_HEIGHT;
   }
  }
  for(const b of entities.values())if(b.kind==="building"){
   const spec=platformSpec(b);if(!spec)continue;
   const col=b.footprintCol??b.gridCol,row=b.footprintRow??b.gridRow;
   for(let dy=0;dy<(b.footprintHeight??1);dy++)for(let dx=0;dx<(b.footprintWidth??1);dx++){const t=tileAt(grid,col+dx,row+dy);if(t&&(t.structureId===b.id||t.fortificationId===b.id))t.structureHeight=spec.height;}
  }
  for(const b of entities.values())if(b.type==="stockpile"||b.type==="stockpile-module"){
   const w=b.footprintWidth,h=b.footprintHeight;if(w>=3&&h>=3)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const t=tileAt(grid,b.footprintCol+x,b.footprintRow+y);if(t?.structureId===b.id)t.walkable=stockpileAisle(w,h,x,y);}
  }
  for(const s of sides)syncStorageModules(s);
  migrateLegacyKeepTravel(grid,[...entities.values()]);
  projectiles.splice(0,projectiles.length,...cp.projectiles);fireSystem.cells.clear();for(const cell of cp.fire.cells)fireSystem.cells.set(cell.col+","+cell.row,cell);fireSystem.spreadTick=cp.fire.spreadTick;
  tick=cp.tick;elapsed=cp.elapsed;carry=cp.carry;winner=cp.winner;reason=cp.reason;phase=cp.phase;routeCursor=cp.routeCursor;serial=cp.serial;projectileSerial=cp.projectileSerial??0;paused=false;
 }
 return {get phase(){return phase;},sideOf:id=>sides.find(s=>s.id===id)?.side,advance,command,snapshot,surrender,checkpoint,inspectAI:side=>inspectAI(sides[side]?.ai)};
}

// Legacy server import remains compatible; explicit wall-clock origin only at transport boundary.
export function createMatch(players,now=Date.now(),options={}){return createGameSession(players,now,options);}

/** Private, versioned full-state checkpoint. Never exposed as an opponent snapshot. */
function validateCheckpoint(raw,scenario){
 const invalid=()=>{throw new MatchError("Nieprawidłowy lub nieobsługiwany zapis sesji.");};
 if(!raw||raw.version!==1||raw.scenario?.id!==scenario.id||raw.scenario?.size!==scenario.size)invalid();
 const cp=structuredClone(raw),finite=n=>typeof n==="number"&&Number.isFinite(n),nonnegative=n=>finite(n)&&n>=0,integer=n=>Number.isSafeInteger(n)&&n>=0;
 const validPoint=p=>p&&finite(p.x)&&finite(p.y)&&p.x>=0&&p.y>=0&&p.x<scenario.size*25&&p.y<scenario.size*25;
 if(![cp.tick,cp.serial,cp.routeCursor].every(integer)||![cp.elapsed,cp.carry].every(nonnegative)||cp.carry>=1||!["playing","finished"].includes(cp.phase)||!(cp.winner===null||cp.winner==="draw"||integer(cp.winner)&&cp.winner<(scenario.participants??2))||typeof cp.reason!=="string")invalid();
 const nodeKeys=new Set();
 if(cp.naturalResources!==undefined){
  if(!Array.isArray(cp.naturalResources)||cp.naturalResources.length>scenario.size**2*2)invalid();
  for(const record of cp.naturalResources){
   if(!Array.isArray(record)||record.length!==2)invalid();
   const [key,times]=record,match=typeof key==="string"&&/^(forest|deer):(0|[1-9][0-9]*)$/.exec(key);
   if(!match||+match[2]>=scenario.size**2||nodeKeys.has(key)||!Array.isArray(times)||times.length<1||times.length>(match[1]==="forest"?1:2)||times.some(time=>!finite(time)||time<=cp.elapsed))invalid();
   nodeKeys.add(key);
  }
 }
 if(!Array.isArray(cp.sides)||cp.sides.length!==(scenario.participants??2)||!Array.isArray(cp.entities)||!Array.isArray(cp.changes)||!Array.isArray(cp.projectiles)||!Array.isArray(cp.fire?.cells)||!integer(cp.fire.spreadTick))invalid();
 const ids=new Set(),entityById=new Map();
 for(const e of cp.entities){
  if(!e||typeof e.id!=="string"||!/^e[1-9][0-9]*$/.test(e.id)||ids.has(e.id)||Number(e.id.slice(1))>cp.serial||!integer(e.side)||e.side>=cp.sides.length||!["unit","building"].includes(e.kind)||!validPoint(e)||!nonnegative(e.health)||!nonnegative(e.maxHealth)||e.health>e.maxHealth||e.team!==teamOf(e.side))invalid();
  if(e.kind==="building"&&!has(MATCH_BUILDINGS,e.type))invalid();
  if(e.buildBatch!==undefined&&(e.kind!=="building"||!["wall-low","wall-high"].includes(e.type)||typeof e.buildBatch!=="string"||!/^e[1-9][0-9]*$/.test(e.buildBatch)))invalid();
  if(e.combatOrder!==undefined&&(!integer(e.combatOrder)||e.combatOrder>=2048**2))invalid();
  if(e.storageModuleSlots!==undefined&&(!e.storageParentId||![4,50,100,250].includes(e.storageModuleSlots)))invalid();
  if(e.storagePrice!==undefined&&(!e.storagePrice||Object.keys(e.storagePrice).some(k=>!["wood","stone","gold"].includes(k))||Object.values(e.storagePrice).some(n=>!nonnegative(n)||n>100)))invalid();ids.add(e.id);entityById.set(e.id,e);
 }
 for(const e of cp.entities){
  if(e.patrol!==undefined&&(e.patrol!==true||e.kind!=="unit"||!Array.isArray(e.movementOrders)||e.movementOrders.length!==2||!e.movementOrders.every(validPoint)))invalid();
  const supported=b=>b&&b.kind==="building"&&platformSpec(b);
  const permitted=b=>supported(b)&&(b.side===e.side||["wall-high","wall-low"].includes(b.type));
  if(e.heightZ!==undefined&&(!nonnegative(e.heightZ)||e.heightZ>10000))invalid();
  if(e.platformId!==undefined){const b=entityById.get(e.garrisonId),spec=supported(b);if(!permitted(b)||e.platformId!==b.id+":"+spec.id||e.heightZ===undefined||e.platformTravel?.phase!=="link"&&e.heightZ>spec.height)invalid();}
  if(e.platformTravel!==undefined){
   const t=e.platformTravel,b=entityById.get(t?.buildingId);
   if(!t||!permitted(b)||!["waiting","gate","enter","roof","exit-wait","exit","link"].includes(t.phase)||!Array.isArray(t.route)||t.route.length>128||t.route.some(p=>!validPoint(p)||!nonnegative(p.z)||p.z>supported(b).height)||t.waitingPoint!==undefined&&!validPoint(t.waitingPoint)||t.access!==undefined&&!validPoint(t.access)||t.supportId!==undefined&&typeof t.supportId!=="string"||t.exitAfter!==undefined&&typeof t.exitAfter!=="boolean")invalid();
   if(t.links!==undefined&&(!Array.isArray(t.links)||t.links.length>cp.entities.length||new Set(t.links).size!==t.links.length||t.links.some(id=>!permitted(entityById.get(id)))))invalid();
   const final=entityById.get(t.links?.at(-1)??t.buildingId);
   if(t.destination!==undefined&&(!validPoint(t.destination)||t.destination.z!==supported(final).height))invalid();
  }
 }
 for(let i=0;i<cp.sides.length;i++){
  const p=cp.sides[i],e=p?.economy;
  if(!p||p.side!==i||typeof p.id!=="string"||!validPoint(p.campfire)||!e||!nonnegative(e.gold)||!nonnegative(e.housing)||!Array.isArray(e.villagers)||!Array.isArray(e.worksites)||!Array.isArray(e.logistics?.storages))invalid();
  if(p.ai!==undefined&&(p.controller!=="ai"||!validAIState(p.ai)))invalid();
  if(!has(TAX_RULES,e.tax)||![0,0.5,1,1.5,2].includes(e.ration))invalid();
  if(e.logistics.foodDisabled!==undefined&&(!Array.isArray(e.logistics.foodDisabled)||new Set(e.logistics.foodDisabled).size!==e.logistics.foodDisabled.length||e.logistics.foodDisabled.some(r=>!["apples","meat","cheese","bread"].includes(r))))invalid();
  const storeIds=new Set(),workerIds=new Set(e.villagers.map(v=>v?.id)),reservations=new Set();
  if(workerIds.size!==e.villagers.length||e.villagers.some(v=>!v||typeof v.id!=="string"||!validPoint(v)||
    v.health!==undefined&&(!finite(v.health)||v.health<=0)||v.illUntil!==undefined&&!nonnegative(v.illUntil)))invalid();
  for(const storage of e.logistics.storages){
   const entity=entityById.get(storage?.id);
   if(!entity||entity.kind!=="building"||entity.side!==i||MATCH_BUILDINGS[entity.type].storage!==storage.type||
     storeIds.has(storage.id)||!integer(storage.capacitySlots)||storage.capacitySlots===0||
     !storage.inventory||typeof storage.inventory!=="object"||Array.isArray(storage.inventory))invalid();
   if(storage.layoutVersion!==undefined&&storage.layoutVersion!==2)invalid();
   if(storage.layoutVersion===2){
    const modules=cp.entities.filter(m=>m.storageParentId===entity.id&&m.side===i);
    const capacity=storageModuleCapacity(storage.type);
    if(storage.capacitySlots!==capacity*(1+modules.length)||modules.some(m=>m.type!==entity.type+"-module"||m.storageModuleSlots!==capacity))invalid();
    if(storage.slotOrder!==undefined&&(!storage.slotOrder||typeof storage.slotOrder!=="object"||Array.isArray(storage.slotOrder)||Object.entries(storage.slotOrder).some(([k,r])=>{const [id,slot]=k.split(":");return ![entity.id,...modules.map(m=>m.id)].includes(id)||!["0","1","2","3"].includes(slot)||!has(RESOURCE_DEFINITIONS,r)||RESOURCE_DEFINITIONS[r].storage!==storage.type;})))invalid();
   }
   storeIds.add(storage.id);
   for(const [id,n] of Object.entries(storage.inventory))if(!has(RESOURCE_DEFINITIONS,id)||RESOURCE_DEFINITIONS[id].storage!==storage.type||!nonnegative(n))invalid();
   if(storage.reservations!==undefined&&(!storage.reservations||typeof storage.reservations!=="object"||Array.isArray(storage.reservations)))invalid();
   const reserved={};
   for(const [workerId,reservation] of Object.entries(storage.reservations??{})){
    if(!workerIds.has(workerId)||reservations.has(workerId)||!reservation||!["input","output"].includes(reservation.direction)||
      !Array.isArray(reservation.items)||!reservation.items.length)invalid();
    reservations.add(workerId);
    for(const item of reservation.items){
     if(!item||!has(RESOURCE_DEFINITIONS,item.resource)||RESOURCE_DEFINITIONS[item.resource].storage!==storage.type||!nonnegative(item.amount)||item.amount===0)invalid();
     if(reservation.direction==="input")reserved[item.resource]=(reserved[item.resource]??0)+item.amount;
    }
   }
   if(storageCommittedSlots(storage)>storage.capacitySlots+1e-8||Object.entries(reserved).some(([resource,amount])=>amount>(storage.inventory[resource]??0)+1e-8))invalid();
  }
  if(e.worksites.some(w=>{const building=entityById.get(w?.id);return !building||building.side!==i||building.kind!=="building";}))invalid();
 }
 if(new Set(cp.sides.map(s=>s.id)).size!==cp.sides.length)invalid();
 const seen=new Set();
 for(const item of cp.changes){if(!Array.isArray(item)||item.length!==2)invalid();const [i,t]=item;if(!integer(i)||i>=scenario.size**2||seen.has(i)||!t||t.row!==Math.floor(i/scenario.size)||t.col!==i%scenario.size||typeof t.walkable!=="boolean"||typeof t.buildable!=="boolean"||typeof t.terrain!=="string"||!finite(t.elevation)||t.structureId&&!ids.has(t.structureId)||t.fortificationId&&!ids.has(t.fortificationId)||t.campfireOwner&&entityById.get(t.campfireOwner)?.type!=="keep"||t.keepEntranceId&&entityById.get(t.keepEntranceId)?.type!=="keep")invalid();seen.add(i);}
 for(const p of cp.projectiles)if(!p||!validPoint(p.start)||!nonnegative(p.elapsed)||!nonnegative(p.duration)||!nonnegative(p.damage)||p.start.z!==undefined&&!nonnegative(p.start.z)||p.spatial!==undefined&&p.spatial!==true||p.kind!==undefined&&!["arrow","bolt","sling-stone","fire-pot","catapult-stone","trebuchet-stone"].includes(p.kind))invalid();
 for(const f of cp.fire.cells)if(!f||!integer(f.col)||!integer(f.row)||f.col>=scenario.size||f.row>=scenario.size||![f.intensity,f.damageTimer,f.spreadTimer].every(nonnegative))invalid();
 return cp;
}
export function restoreGameSession(checkpoint,now=0,options={}){
 if(!checkpoint?.scenario||!Array.isArray(checkpoint.sides))throw new MatchError("Nieprawidłowy zapis sesji.");
 return createGameSession(checkpoint.sides,now,{...options,scenario:checkpoint.scenario,checkpoint});
}
