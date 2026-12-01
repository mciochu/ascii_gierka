import {advanceGarrisons,advanceMoatWork,assignMoatWorkCore,issueGarrisonCore,releaseGarrisonCore,leaveGarrisonCore,finishMoatWorkCore} from "../src/engine/fortress-work.ts";
import {applyFortificationToTile,canPlaceFortification,completeMoatState,removeFortificationFromTile,setFortificationGate} from "../src/engine/fortifications.ts";
import {activateSpecial} from "../src/engine/special-actions.ts";
import {garrisonCapacity} from "../src/engine/battle.ts";
import {isDiggableTerrain} from "../src/engine/grid.ts";
import {attachConstruction,detachConstruction,resolveProductionPlacement,spendConstruction} from "../src/engine/construction.ts";
import {activeMap} from "../src/maps/active-map.ts";
import {orderMove,orderAttack,orderAttackMove,orderStop,orderStance} from "../src/engine/orders.ts";
import {advanceBattle,advanceCombatMovement,resetCombatTarget,createBattleProjectile} from "../src/engine/battle.ts";
import {createFireSystemState,serializeFireSystem} from "../src/engine/fire-system.ts";
import {MovementCrowd,enqueueMovementOrder,clearMovementOrder} from "../src/engine/movement.ts";
import {getFearDamageMultiplier} from "../src/engine/simulation.ts";
import {specialSpec} from "../src/engine/special-buildings.ts";
import {createFactionSimulation,advanceSimulation,addWorksite,removeWorksite,spendStoredResource,recruitFromCampfire,syncPopulationCounters,syncResourceCounters,setHovelCapacity} from "../src/engine/simulation.ts";
import {advanceCivilianWorld} from "../src/engine/civilian-world.ts";
import {DEFAULT_STORAGE_CAPACITY,addStorage,removeStorage,getResourceTotal,tradeAtMarket} from "../src/engine/logistics.ts";
import {calculateRepairCost} from "../src/engine/town-rules.ts";
import {advanceUnitRoute,smoothRoute,formationDestinations} from "../src/engine/movement.ts";
import {canStrike,attackDistance,attackRange,isRangedUnit} from "../src/engine/unit-ai.ts";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES,productionCycle,productionBatch,marketQuote} from "../src/engine/economy-rules.ts";
import {horseStockAfter} from "../src/engine/special-buildings.ts";
import {createWorldGrid,findGridPath,tileAt,worldToCell,worldPositionForCell} from "../src/engine/grid.ts";
import {resolveFootprintPlacement,reserveBuildingFootprint,releaseBuildingFootprint,buildingAllowedTerrainForId} from "../src/engine/placement.ts";
import {unitCombatStats,armorDamageMultiplier,unitAttackInterval} from "../src/engine/warfare.ts";
import {MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS,MATCH_MAP,createMatchStock,foodTotal} from "../src/multiplayer/rules.ts";

const STEP=0.1, MAX_UNITS=100, MAX_BUILDINGS=70, MAX_ORDERS=64;
const WIDTH=MATCH_MAP.size*25;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const has=(obj,key)=>typeof key==="string"&&Object.hasOwn(obj,key);
const point=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<WIDTH&&y<WIDTH;
export class MatchError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(msg,status)=>{throw new MatchError(msg,status);};
let baseGrid;
function gridForMatch(){
 baseGrid??=createWorldGrid(MATCH_MAP.size);
 return {...baseGrid,tiles:baseGrid.tiles.map(t=>({...t}))};
}

// The same mutable entity state is used by the headless and rendered engine.
function coreEntity(e){
 e.team=e.side===0?"player":"enemy";
 e.health=e.hp;e.maxHealth=e.maxHp;
 delete e.hp;delete e.maxHp;
 Object.defineProperties(e,{hp:{get(){return this.health},set(v){this.health=v}},maxHp:{get(){return this.maxHealth},set(v){this.maxHealth=v}}});
 if(e.kind==="unit"){
  const stat=unitCombatStats(e.type);
  Object.assign(e,{unitClass:e.type,attackDamage:stat.damage,attackRange:stat.range,moveSpeed:stat.speed,stance:"defensive"});
  if(e.type==="lord")e.lordSide=e.team;
 }else{
  e.structureType=e.type;
  if(/^(wall-|gate-)/.test(e.type)||["moat-plan","moat","bridge","drawbridge"].includes(e.type)){e.fortificationKind=e.type;e.gridCol=Math.floor(e.x/25);e.gridRow=Math.floor(e.y/25);}
  const spec=specialSpec(e.type);
  if(e.type==="stables"||e.type==="dog-kennel"){e.specialStock=spec.capacity??4;e.specialProgress=0;}
 }
 return e;
}
export function createMatch(players,now=Date.now()){
 const grid=gridForMatch(),entities=new Map(),fireSystem=createFireSystemState(),projectiles=[];
 const sides=players.map((p,side)=>({side,id:p.id,nick:p.nick,stock:createMatchStock(),population:12,housing:20,employed:0,connected:true,economy:null}));
 let serial=0,tick=0,elapsed=0,last=now,carry=0,winner=null,reason="",paused=false,phase="playing",routeCursor=0;
 const find=id=>entities.get(id);
 const owned=(side,kind)=>[...entities.values()].filter(e=>e.side===side&&(!kind||e.kind===kind)&&e.hp>0);
 function buildingAt(type,side,x,y,initial=false){
  const r=MATCH_BUILDINGS[type],t=worldToCell(grid,{x,y});if(!t)return null;
  if(/^(wall-|gate-)/.test(type)||["moat-plan","bridge","drawbridge"].includes(type)){
   if(!canPlaceFortification(grid,t.col,t.row,type)||(type==="moat-plan"&&!isDiggableTerrain(t.terrain)))return null;
   const bridge=type==="bridge"||type==="drawbridge",p=worldPositionForCell(grid,t.col,t.row);
   if(!p||[...entities.values()].some(e=>e.kind==="unit"&&e.health>0&&distance(e,p)<38||e.fortificationKind&&e.gridCol===t.col&&e.gridRow===t.row&&!(bridge&&e.fortificationKind==="moat")))return null;
   if(bridge&&![...entities.values()].some(e=>e.fortificationKind==="moat"&&e.gridCol===t.col&&e.gridRow===t.row))return null;
   const e=coreEntity({id:"e"+(++serial),side,kind:"building",type,...p,hp:r.hp,maxHp:r.hp,size:1,width:1,height:1,gateOpen:type==="drawbridge",gateAutoClose:true,workProgress:0});
   if(!applyFortificationToTile(grid,e))return null;entities.set(e.id,e);if(bridge){const moat=[...entities.values()].find(m=>m.fortificationKind==="moat"&&m.gridCol===t.col&&m.gridRow===t.row);if(moat)finishMoatWorkCore([...entities.values()],moat.id);}return e;
  }
  if(type==="stairs"&&!owned(side,"building").some(e=>(e.fortificationKind==="wall-high"||e.fortificationKind==="wall-low")&&distance(e,{x,y})<=grid.tileWidth*1.1))return null;
  const allowed=buildingAllowedTerrainForId(type)??(r.production&&PRODUCTION_RECIPES[r.production].source==="oasis"?"oasis":undefined);
  if(!initial&&allowed&&t.terrain!==allowed)return null;
  if(!initial&&type==="woodcutter"&&!grid.tiles.some(q=>q.terrain==="forest"&&Math.hypot((q.col+.5)*25-x,(q.row+.5)*25-y)<=PRODUCTION_RECIPES.woodcutter.sourceRange))return null;
  let footprint=resolveFootprintPlacement(grid,t.col,t.row,r,allowed);
  if(initial&&!footprint){
   for(let radius=1;radius<=20&&!footprint;radius++)for(let dy=-radius;dy<=radius&&!footprint;dy++)for(let dx=-radius;dx<=radius&&!footprint;dx++){
    if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
    footprint=resolveFootprintPlacement(grid,t.col+dx,t.row+dy,r,allowed);
   }
  }
  if(!footprint)return null;
  if(!initial&&[...entities.values()].some(e=>e.kind==="unit"&&e.hp>0&&footprint.cells.some(c=>c.col===Math.floor(e.x/25)&&c.row===Math.floor(e.y/25))))return null;
  const e={id:"e"+(++serial),side,kind:"building",type,x:footprint.center.x,y:footprint.center.y,hp:r.hp,maxHp:r.hp,size:r.size,width:r.width,height:r.height,passable:r.passable,output:r.production?PRODUCTION_RECIPES[r.production].output.resource:undefined,cooldown:0,progress:0,cycles:0,workers:0,gateOpen:false};
  if(!reserveBuildingFootprint(grid,e,footprint))return null;
  coreEntity(e);entities.set(e.id,e);return e;
 }
 function spawn(type,side,origin){
  const center=worldToCell(grid,origin);if(!center)return null;
  const occupied=new Set([...entities.values()].filter(e=>e.kind==="unit"&&e.hp>0).map(e=>Math.floor(e.x/25)+":"+Math.floor(e.y/25)));
  for(let radius=1;radius<=12;radius++)for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
   const col=center.col+dx,row=center.row+dy,t=tileAt(grid,col,row);
   if(!t?.walkable||occupied.has(col+":"+row))continue;
   const r=unitCombatStats(type),p=worldPositionForCell(grid,col,row);
   const e={id:"e"+(++serial),side,kind:"unit",type,...p,hp:r.health,maxHp:r.health,size:1,cooldown:0,path:[],goal:null,target:null,repath:0};
   coreEntity(e);entities.set(e.id,e);return e;
  }
  return null;
 }
 // Symmetrical starting economy and army on the original 200×200 frontier terrain.
 for(const side of [0,1]){
  const x=side===0?1050:2400,y=side===0?900:900,dir=side===0?1:-1;
  const keep=buildingAt("keep",side,x,y,true);
  const barracks=buildingAt("barracks",side,x-dir*175,y-125,true);
  if(!keep||!barracks)throw Error("Starting castle placement failed");
  buildingAt("hovel",side,x-dir*150,y+125,true);
  buildingAt("apple-orchard",side,x+dir*150,y+150,true);
  buildingAt("woodcutter",side,x-dir*240,y+200,true);
  buildingAt("stockpile",side,x-dir*250,y-230,true);
  buildingAt("granary",side,x+dir*230,y-230,true);
  buildingAt("armory",side,x+dir*200,y+245,true);
  spawn("lord",side,keep);
  for(let i=0;i<5;i++)spawn("spearmen",side,barracks);
  for(let i=0;i<4;i++)spawn("archers",side,barracks);
 }
 // The original economy is the only inventory/population authority for each faction.
 function storageRecord(e,inventory={}){
  return {id:e.id,type:MATCH_BUILDINGS[e.type].storage,x:e.x,y:e.y,capacitySlots:DEFAULT_STORAGE_CAPACITY,moduleCount:0,inventory};
 }
 function attachWorksite(s,e,source,initial=false){
  if(initial&&e.type==="hovel"){e.construction={housing:8};return;} // housing already provided at game start
  e.construction=attachConstruction(s.economy,e,e.type,source);
 }
 function refreshEconomy(s){
  const state=s.economy;
  s.stock.gold=state.gold;
  s.stock.horse=owned(s.side,"building").filter(b=>b.type==="stables").reduce((n,b)=>n+(b.specialStock??0),0);
  for(const id of Object.keys(RESOURCE_DEFINITIONS))s.stock[id]=getResourceTotal(state.logistics,id);
  s.population=state.population;s.housing=state.housing;s.employed=state.population-state.unemployed;
  for(const e of owned(s.side,"building")){
   const site=state.worksites.find(w=>w.id===e.id);
   if(site){e.workers=site.workerIds.length;e.progress=site.productionProgress??0;e.waiting=site.waitingReason??"";e.output=site.outputVariant??e.output;}
  }
 }
 function debit(s,cost){
  for(const [id,n] of Object.entries(cost)){if(!n)continue;if(id==="gold")s.economy.gold-=n;else if(id==="horse"){let remaining=n;for(const b of owned(s.side,"building").filter(b=>b.type==="stables")){const used=Math.min(remaining,b.specialStock??0);b.specialStock-=used;remaining-=used;if(!remaining)break;}}else if(!spendStoredResource(s.economy,id,n))throw Error("Validated inventory spend failed");}
  refreshEconomy(s);
 }
 for(const s of sides){
  const buildings=owned(s.side,"building"),keep=buildings.find(b=>b.type==="keep");
  const storages=buildings.filter(b=>MATCH_BUILDINGS[b.type].storage).map(e=>{
   const type=MATCH_BUILDINGS[e.type].storage;
   return storageRecord(e,Object.fromEntries(Object.entries(RESOURCE_DEFINITIONS).filter(([id,r])=>r.storage===type&&s.stock[id]>0).map(([id])=>[id,s.stock[id]])));
  });
  const dir=s.side===0?1:-1;
  s.economy=createFactionSimulation({x:keep.x+dir*100,y:keep.y+75},12,20,s.stock.gold,storages);
  for(const e of buildings)attachWorksite(s,e,undefined,true);
  refreshEconomy(s);
 }
 function detachBuilding(e){const s=sides[e.side];detachConstruction(s.economy,e.construction??{});refreshEconomy(s);}
 function finish(side,why){if(phase==="finished")return;phase="finished";winner=side;reason=why;paused=false;}
 function surrender(side,why="Poddanie przeciwnika"){finish(1-side,why);}
 function setConnected(ids){
  for(const s of sides)s.connected=ids.includes(s.id);
  paused=phase==="playing"&&sides.some(s=>!s.connected);
 }
 function tickOnce(){
  tick++;elapsed+=STEP;
  for(const s of sides){
   advanceSimulation(s.economy,STEP);
   advanceCivilianWorld(s.economy,grid,STEP);
   syncPopulationCounters(s.economy);syncResourceCounters(s.economy);refreshEconomy(s);
  }
  const live=[...entities.values()];
  advanceBattle({grid,entities:live,fireSystem,projectiles,hooks:{
    launch:(unit,target,damage)=>projectiles.push(createBattleProjectile(unit,target,damage,live)),
    fearMultiplier:unit=>getFearDamageMultiplier(sides[unit.side].economy.fear),
    isBot:()=>false
  }},STEP);
  const moving=live.filter(e=>e.kind==="unit"&&e.health>0);
  const crowd=new MovementCrowd(moving.filter(u=>!u.garrisonId));let plans=4;
  for(let i=0;i<moving.length;i++){const u=moving[(routeCursor+i)%moving.length];advanceCombatMovement(grid,u,STEP,crowd,()=>{if(plans<=0)return false;plans--;return true;});}
  if(moving.length)routeCursor=(routeCursor+4)%moving.length;
  advanceGarrisons(grid,live);
  advanceMoatWork(grid,live,STEP,e=>{if(!completeMoatState(grid,e))return false;e.type="moat";e.structureType="moat";return true;},e=>{entities.delete(e.id);detachBuilding(e);});
  for(const s of sides)refreshEconomy(s);
  const deadLords=new Set();
  for(const e of entities.values())if(e.hp<=0){
   if(e.type==="lord")deadLords.add(e.side);
   if(e.kind==="building"){
    releaseGarrisonCore(grid,[...entities.values()],e);if(e.fortificationKind)removeFortificationFromTile(grid,e);else releaseBuildingFootprint(grid,e);detachBuilding(e);
   }
   entities.delete(e.id);
  }
  if(deadLords.size===2)finish("draw","Obaj lordowie polegli.");
  else if(deadLords.size===1)finish(1-[...deadLords][0],"Lord przeciwnika poległ.");
 }
 function advance(timestamp,connectedIds){
  const dt=clamp((timestamp-last)/1000,0,1);last=Math.max(last,timestamp);
  setConnected(connectedIds);
  if(phase!=="playing"||paused){carry=0;return;}
  carry+=dt;
  for(let i=0;carry+1e-8>=STEP&&i<10&&phase==="playing";i++){carry-=STEP;tickOnce();}
 }
 function command(side,c){
  if(phase!=="playing")fail("Mecz już się zakończył.",409);
  if(!c||typeof c!=="object"||Array.isArray(c))fail("Nieprawidłowy rozkaz.");
  if(c.type==="surrender"){surrender(side);return;}
  if(paused)fail("Oczekiwanie na połączenie przeciwnika.",409);
  const s=sides[side];if(!s)fail("Brak gracza.",403);
  if(["move","attack","stop","attack-move","stance","garrison","moat"].includes(c.type)){
   if(!Array.isArray(c.ids)||!c.ids.length||c.ids.length>MAX_ORDERS||c.ids.some(id=>typeof id!=="string"))fail("Nieprawidłowe jednostki.");
   const units=[...new Set(c.ids)].map(find);
   if(units.some(u=>!u||u.side!==side||u.kind!=="unit"||u.hp<=0))fail("Możesz sterować tylko własnym wojskiem.",403);
   if((c.type==="move"||c.type==="attack-move")&&!point(c.x,c.y))fail("Cel poza mapą.");
   const target=c.type==="attack"?find(c.target):null;
   if(c.type==="attack"&&(!target||target.side===side||target.hp<=0))fail("Nieprawidłowy cel ataku.");
   const leaveGarrison=unit=>leaveGarrisonCore(grid,[...entities.values()],unit);
   if(c.type==="garrison"){const b=find(c.building);if(!b||b.side!==side||!garrisonCapacity(b))fail("Wymagana własna fortyfikacja.");issueGarrisonCore(grid,[...entities.values()],units,b);return;}
   if(c.type==="moat"){const b=find(c.building);if(!b||!["dig","fill"].includes(c.mode)||!units.map(u=>assignMoatWorkCore(grid,[...entities.values()],u,b,c.mode)).some(Boolean))fail("Brak dostępnej pracy przy fosie.");return;}
   if(c.type==="stance"&&!["stand-ground","defensive","aggressive"].includes(c.stance))fail("Nieprawidłowa postawa.");
   if(c.type==="attack")for(const u of units)orderAttack(grid,u,target,leaveGarrison);
   if(c.type==="stop")for(const u of units)orderStop(u);
   if(c.type==="stance")for(const u of units)orderStance(u,c.stance);
   if(c.type==="move"||c.type==="attack-move")for(const {unit,point} of formationDestinations(grid,units,c)){if(c.type==="move")orderMove(unit,point.x,point.y,!!c.queued,leaveGarrison);else orderAttackMove(unit,point,leaveGarrison);}
   return;
  }
  if(c.type==="build"){
   if(c.building==="crenellations"){
    const tile=worldToCell(grid,c),wall=owned(side,"building").find(e=>["wall-high","wall-low"].includes(e.fortificationKind)&&e.gridCol===tile?.col&&e.gridRow===tile?.row&&!e.crenellated);
    if(!wall||!spendConstruction(s.economy,{wood:0,stone:5,gold:0}))fail("Blanki wymagają własnego muru i 5 kamienia.");wall.crenellated=true;wall.maxHealth+=100;wall.health+=100;refreshEconomy(s);return;
   }
   if(!has(MATCH_BUILDINGS,c.building)||c.building==="keep"||c.building==="moat"||!point(c.x,c.y))fail("Nieprawidłowa budowla.");
   const rule=MATCH_BUILDINGS[c.building],buildings=owned(side,"building");
   if(buildings.length>=MAX_BUILDINGS)fail("Limit budynków.");
   const keep=buildings.find(b=>b.type==="keep");
   if(!keep||distance(keep,c)>650)fail("Buduj w obrębie 26 pól od własnego donżonu.");
   if(s.stock.wood<rule.wood||s.stock.stone<rule.stone||s.stock.gold<rule.gold)fail("Brak surowców.");
   const production=rule.production||rule.storage||c.building==="market"||c.building==="ox-tether";
   const placement=production?resolveProductionPlacement(grid,[...entities.values()],s.economy,activeMap.hunting,c.building,c.x,c.y):null;
   if(production&&!placement)fail("Nieprawidłowy teren lub brak źródła surowców.");
   const e=buildingAt(c.building,side,c.x,c.y);if(!e)fail("Pole zajęte lub niedostępne.");
   if(!spendConstruction(s.economy,{wood:rule.wood,stone:rule.stone,gold:rule.gold,pitch:c.building==="tar-pit"?1:0})){if(e.fortificationKind)removeFortificationFromTile(grid,e);else releaseBuildingFootprint(grid,e);entities.delete(e.id);fail("Brak surowców.");}
   attachWorksite(s,e,placement?.source);refreshEconomy(s);return;
  }
  if(c.type==="recruit"){
   if(!has(MATCH_UNITS,c.unit))fail("Nieznany typ jednostki.");
   const recipe=MATCH_UNITS[c.unit],b=find(c.building);
   if(!b||b.side!==side||b.kind!=="building"||b.hp<=0||MATCH_BUILDINGS[b.type]?.source!==recipe.source)fail("Wymagany własny budynek rekrutacji.",403);
   if(owned(side,"unit").length>=MAX_UNITS)fail("Limit jednostek.");
   const req=[...recipe.requirements,...(c.unit==="knights"?["horse"]:[])];
   if(s.population-s.employed<1||s.stock.gold<recipe.goldCost||req.some(r=>s.stock[r]<1))fail("Brak złota, mieszkańców lub wyposażenia.");
   if(!spawn(c.unit,side,b))fail("Brak miejsca przy budynku.");
   if(!recruitFromCampfire(s.economy))throw Error("Validated recruitment failed");debit(s,{gold:recipe.goldCost,...Object.fromEntries(req.map(r=>[r,1]))});return;
  }
  if(c.type==="output"){
   const b=find(c.building);
   if(!b||b.side!==side||!OUTPUT_VARIANTS[b.type]?.includes(c.resource))fail("Nieprawidłowy warsztat lub produkt.",403);
   b.output=c.resource;const site=s.economy.worksites.find(w=>w.id===b.id);if(site)site.outputVariant=c.resource;return;
  }
  if(c.type==="special"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building")fail("Wymagany własny budynek.",403);
   activateSpecial(grid,[...entities.values()],fireSystem,b,{launch:(unit,target,damage)=>projectiles.push(createBattleProjectile(unit,target,damage,[...entities.values()])),spendPitch:()=>spendStoredResource(s.economy,"pitch",1),spawnDog:(building)=>spawn("dogs",side,building)});refreshEconomy(s);return;
  }
  if(c.type==="gate"){
   const b=find(c.building);if(!b||b.side!==side||!(b.type.startsWith("gate-")||b.type==="drawbridge"))fail("Wymagana własna brama.",403);
   const tile=worldToCell(grid,b);
   if(b.gateOpen&&[...entities.values()].some(e=>e.kind==="unit"&&e.hp>0&&worldToCell(grid,e)===tile))fail("Brama jest zajęta.");
   setFortificationGate(grid,b,!b.gateOpen);return;
  }
  if(c.type==="trade"){
   const b=find(c.building),r=RESOURCE_DEFINITIONS[c.resource];
   if(!b||b.side!==side||b.type!=="market"||!has(RESOURCE_DEFINITIONS,c.resource)||!r||!["buy","sell"].includes(c.direction)||![1,5].includes(c.quantity)||!r.buyPrice||!r.sellPrice)fail("Nieprawidłowa transakcja.");
   const result=tradeAtMarket(s.economy.logistics,s.economy.gold,c.resource,c.quantity,c.direction);
   if(!result.ok)fail(result.message);s.economy.gold=result.gold;syncResourceCounters(s.economy);refreshEconomy(s);return;
  }
  if(c.type==="repair"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||b.hp>=b.maxHp)fail("Nieprawidłowa naprawa.");
   if([...entities.values()].some(e=>e.side!==side&&e.kind==="unit"&&e.hp>0&&distance(e,b)<150))fail("Odpędź przeciwnika przed naprawą.");
   const rule=MATCH_BUILDINGS[b.type],cost=calculateRepairCost(b.type==="keep"?{wood:0,stone:30,gold:0}:rule,b.hp,b.maxHp);
   if(!cost)fail("Nieprawidłowa naprawa.");const {wood,stone,gold}=cost;
   if(s.stock.wood<wood||s.stock.stone<stone||s.stock.gold<gold)fail("Brak surowców na naprawę.");
   debit(s,{wood,stone,gold});b.hp=b.maxHp;return;
  }
  if(c.type==="demolish"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||b.type==="keep")fail("Nie można rozebrać tej budowli.",403);
   if(b.type==="moat"&&[...entities.values()].some(e=>["bridge","drawbridge"].includes(e.type)&&e.gridCol===b.gridCol&&e.gridRow===b.gridRow))fail("Najpierw usuń most.");
   const storage=s.economy.logistics.storages.find(o=>o.id===b.id);if(storage&&Object.values(storage.inventory).some(n=>n>0))fail("Najpierw opróżnij magazyn.");
   releaseGarrisonCore(grid,[...entities.values()],b);b.hp=0;if(b.fortificationKind)removeFortificationFromTile(grid,b);else releaseBuildingFootprint(grid,b);entities.delete(b.id);detachBuilding(b);return;
  }
  fail("Nieznany rozkaz.");
 }
 function snapshot(side){
  return {tick,elapsed,phase,winner,reason,paused,self:side,players:sides.map(({side,nick,stock,population,housing,employed,connected,economy})=>({side,nick,stock:{...stock},population,housing,employed,connected,popularity:economy.popularity,month:economy.month})),
   fires:serializeFireSystem(fireSystem),
   civilians:sides.flatMap(s=>s.economy.villagers.map(v=>({id:s.side+"-"+v.id,side:s.side,x:v.x,y:v.y,status:v.status,role:v.role,cargo:!!v.cargo?.length}))),
   entities:[...entities.values()].filter(e=>e.hp>0).map(({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,attackTargetId,gateOpen,progress,workers,waiting,garrisonId,crenellated,workProgress,specialStock})=>({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,target:attackTargetId,gateOpen,progress,workers,waiting,garrisonId,crenellated,workProgress,specialStock}))};
 }
 return {get phase(){return phase;},sideOf:id=>sides.find(s=>s.id===id)?.side,advance,command,snapshot,surrender};
}
