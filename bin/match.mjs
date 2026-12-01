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

// Adapt network records to the same pure combat rules as the original game.
function combatView(e){
 const stat=e.kind==="unit"?unitCombatStats(e.type):MATCH_BUILDINGS[e.type];
 return {...e,team:e.side===0?"player":"enemy",health:e.hp,unitClass:e.type,attackRange:stat.range,attackDamage:stat.damage};
}
export function createMatch(players,now=Date.now()){
 const grid=gridForMatch(),entities=new Map();
 const sides=players.map((p,side)=>({side,id:p.id,nick:p.nick,stock:createMatchStock(),population:12,housing:20,employed:0,connected:true,economy:null}));
 let serial=0,tick=0,elapsed=0,last=now,carry=0,winner=null,reason="",paused=false,phase="playing",routeBudget=0,routeCursor=0;
 const find=id=>entities.get(id);
 const owned=(side,kind)=>[...entities.values()].filter(e=>e.side===side&&(!kind||e.kind===kind)&&e.hp>0);
 function buildingAt(type,side,x,y,initial=false){
  const r=MATCH_BUILDINGS[type],t=worldToCell(grid,{x,y});if(!t)return null;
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
  entities.set(e.id,e);return e;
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
   entities.set(e.id,e);return e;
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
 function attachWorksite(s,e){
  const rule=MATCH_BUILDINGS[e.type];
  if(rule.production){
   addWorksite(s.economy,{id:e.id,kind:"production",productionType:rule.production,requiredWorkers:PRODUCTION_RECIPES[rule.production].workers,workerIds:[],enabled:true,x:e.x,y:e.y,productionProgress:0});
  }else if(e.type==="ox-tether"){
   const quarry=owned(e.side,"building").filter(b=>b.type==="quarry").sort((a,b)=>distance(a,e)-distance(b,e))[0];
   addWorksite(s.economy,{id:e.id,kind:"production",requiredWorkers:1,workerIds:[],enabled:true,x:e.x,y:e.y,oxTetherFor:quarry?.id});
  }
 }
 function refreshEconomy(s){
  const state=s.economy;
  s.stock.gold=state.gold;
  for(const id of Object.keys(RESOURCE_DEFINITIONS))s.stock[id]=getResourceTotal(state.logistics,id);
  s.population=state.population;s.housing=state.housing;s.employed=state.population-state.unemployed;
  for(const e of owned(s.side,"building")){
   const site=state.worksites.find(w=>w.id===e.id);
   if(site){e.workers=site.workerIds.length;e.progress=site.productionProgress??0;e.waiting=site.waitingReason??"";e.output=site.outputVariant??e.output;}
  }
 }
 function debit(s,cost){
  for(const [id,n] of Object.entries(cost)){if(!n)continue;if(id==="gold")s.economy.gold-=n;else if(id==="horse")s.stock.horse-=n;else if(!spendStoredResource(s.economy,id,n))throw Error("Validated inventory spend failed");}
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
  for(const e of buildings)attachWorksite(s,e);
  refreshEconomy(s);
 }
 function detachBuilding(e){
  const s=sides[e.side],r=MATCH_BUILDINGS[e.type];
  if(r.storage)removeStorage(s.economy.logistics,e.id);
  if(s.economy.worksites.some(w=>w.id===e.id))removeWorksite(s.economy,e.id);
  if(r.housing)setHovelCapacity(s.economy,-r.housing/8);
  refreshEconomy(s);
 }
 function finish(side,why){if(phase==="finished")return;phase="finished";winner=side;reason=why;paused=false;}
 function surrender(side,why="Poddanie przeciwnika"){finish(1-side,why);}
 function setConnected(ids){
  for(const s of sides)s.connected=ids.includes(s.id);
  paused=phase==="playing"&&sides.some(s=>!s.connected);
 }
 function assignPath(e,goal){
  if(routeBudget<=0)return false;routeBudget--;
  const path=findGridPath(grid,e,goal,4500);
  e.path=path?smoothRoute(grid,e,path):[];e.repath=elapsed+1.25;return !!path;
 }
 function clearOrder(e){e.goal=null;e.target=null;e.path=[];e.repath=0;}
 function walk(e,dt){
  if(!e.path.length)return;
  const adapter={x:e.x,y:e.y,moveTarget:e.path[0],movementQueue:e.path.slice(1)};
  const result=advanceUnitRoute(grid,adapter,unitCombatStats(e.type).speed*dt);
  e.x=adapter.x;e.y=adapter.y;
  e.path=adapter.moveTarget?[adapter.moveTarget,...adapter.movementQueue]:[];
  if(result==="blocked"){e.path=[];e.repath=0;}
 }
 function hit(attacker,target,damage){
  const ranged=attacker.kind==="building"||isRangedUnit(combatView(attacker));
  const multiplier=target.kind==="unit"?armorDamageMultiplier(attacker.type,target.type,ranged):1;
  target.hp=Math.max(0,target.hp-damage*multiplier*(attacker.type==="miners"&&target.kind==="building"&&/^(wall-|gate-|tower|watchtower)/.test(target.type)?8:1));
 }
 function tickOnce(){
  tick++;elapsed+=STEP;routeBudget=8;
  const live=[...entities.values()].filter(e=>e.hp>0);
  for(const s of sides){
   advanceSimulation(s.economy,STEP);
   advanceCivilianWorld(s.economy,grid,STEP);
   syncPopulationCounters(s.economy);syncResourceCounters(s.economy);refreshEconomy(s);
  }
  const units=live.filter(e=>e.kind==="unit");
  const ordered=units.length?units.slice(routeCursor%units.length).concat(units.slice(0,routeCursor%units.length)):units;
  routeCursor+=8;
  for(const e of live.filter(e=>e.kind==="building")){
   if(e.hp<=0)continue;
   const rule=MATCH_BUILDINGS[e.type],s=sides[e.side];
   if(e.type==="stables"){
    const cap=4*live.filter(o=>o.side===e.side&&o.type==="stables"&&o.hp>0).length;
    const next=horseStockAfter(s.stock.horse,e.progress,STEP,cap);
    s.stock.horse=next.stock;e.progress=next.progress;
   }
   if(e.type==="wolf-pit"){
    const enemy=units.find(u=>u.side!==e.side&&u.hp>0&&Math.floor(u.x/25)===Math.floor(e.x/25)&&Math.floor(u.y/25)===Math.floor(e.y/25));
    if(enemy){enemy.hp=Math.max(0,enemy.hp-90);e.hp=0;continue;}
   }
   e.cooldown=Math.max(0,e.cooldown-STEP);
   if(e.type==="apothecary"&&e.cooldown===0){const patient=units.find(u=>u.side===e.side&&u.hp>0&&u.hp<u.maxHp&&distance(u,e)<(rule.range??150));if(patient){patient.hp=Math.min(patient.maxHp,patient.hp+8);e.cooldown=rule.interval??2;}}
   if(rule.damage&&e.cooldown===0){
    let target,range=rule.range;
    for(const enemy of units)if(enemy.side!==e.side&&enemy.hp>0&&distance(e,enemy)<=range){target=enemy;range=distance(e,enemy);}
    if(target){hit(e,target,rule.damage);e.cooldown=rule.interval??1.2;}
   }
  }
  for(const u of ordered){
   if(u.hp<=0)continue;
   const stat=unitCombatStats(u.type);u.cooldown=Math.max(0,u.cooldown-STEP);
   let target=u.target?find(u.target):null;
   if(!target||target.hp<=0||target.side===u.side){u.target=null;target=null;}
   if(target){
    if(canStrike(grid,combatView(u),combatView(target))){
     u.path=[];if(u.cooldown===0&&stat.damage){hit(u,target,stat.damage);u.cooldown=unitAttackInterval(u.type);}
     continue;
    }
    if(elapsed>=u.repath&&(!u.path.length||!u.lastTarget||distance(u.lastTarget,target)>35)){
     if(assignPath(u,target))u.lastTarget={x:target.x,y:target.y};
    }
    walk(u,STEP);continue;
   }
   if(u.goal){
    if(!u.path.length&&distance(u,u.goal)<=25){u.goal=null;}
    else if(!u.path.length&&elapsed>=u.repath){if(assignPath(u,u.goal)){if(!u.path.length)u.goal=null;else u.goal={...u.path.at(-1)};}}
    walk(u,STEP);
   }
   if((!u.goal||u.type==="horse-archers")&&stat.damage&&u.cooldown===0){
    let nearest,range=Infinity;
    const view=combatView(u);
    for(const enemy of live)if(enemy.side!==u.side&&enemy.hp>0){const other=combatView(enemy),d=attackDistance(grid,view,other);if(d<=range&&d<=attackRange(grid,view,other)&&canStrike(grid,view,other)){range=d;nearest=enemy;}}
    if(nearest){hit(u,nearest,stat.damage);u.cooldown=unitAttackInterval(u.type);}
   }
  }
  const deadLords=new Set();
  for(const e of entities.values())if(e.hp<=0){
   if(e.type==="lord")deadLords.add(e.side);
   if(e.kind==="building"){
    releaseBuildingFootprint(grid,e);detachBuilding(e);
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
  if(["move","attack","stop"].includes(c.type)){
   if(!Array.isArray(c.ids)||!c.ids.length||c.ids.length>MAX_ORDERS||c.ids.some(id=>typeof id!=="string"))fail("Nieprawidłowe jednostki.");
   const units=[...new Set(c.ids)].map(find);
   if(units.some(u=>!u||u.side!==side||u.kind!=="unit"||u.hp<=0))fail("Możesz sterować tylko własnym wojskiem.",403);
   if(c.type==="move"&&!point(c.x,c.y))fail("Cel poza mapą.");
   const target=c.type==="attack"?find(c.target):null;
   if(c.type==="attack"&&(!target||target.side===side||target.hp<=0))fail("Nieprawidłowy cel ataku.");
   for(const u of units){clearOrder(u);if(c.type==="attack")u.target=target.id;}
   if(c.type==="move")for(const {unit,point} of formationDestinations(grid,units,c))unit.goal=point;
   return;
  }
  if(c.type==="build"){
   if(!has(MATCH_BUILDINGS,c.building)||c.building==="keep"||!point(c.x,c.y))fail("Nieprawidłowa budowla.");
   const rule=MATCH_BUILDINGS[c.building],buildings=owned(side,"building");
   if(buildings.length>=MAX_BUILDINGS)fail("Limit budynków.");
   const keep=buildings.find(b=>b.type==="keep");
   if(!keep||distance(keep,c)>650)fail("Buduj w obrębie 26 pól od własnego donżonu.");
   if(s.stock.wood<rule.wood||s.stock.stone<rule.stone||s.stock.gold<rule.gold)fail("Brak surowców.");
   const e=buildingAt(c.building,side,c.x,c.y);if(!e)fail("Pole zajęte lub niedostępne.");
   debit(s,{wood:rule.wood,stone:rule.stone,gold:rule.gold});if(rule.housing)setHovelCapacity(s.economy,rule.housing/8);if(rule.storage)addStorage(s.economy.logistics,storageRecord(e));attachWorksite(s,e);refreshEconomy(s);return;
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
  if(c.type==="gate"){
   const b=find(c.building);if(!b||b.side!==side||!b.type.startsWith("gate-"))fail("Wymagana własna brama.",403);
   const tile=worldToCell(grid,b);
   if(b.gateOpen&&[...entities.values()].some(e=>e.kind==="unit"&&e.hp>0&&worldToCell(grid,e)===tile))fail("Brama jest zajęta.");
   b.gateOpen=!b.gateOpen;tile.walkable=b.gateOpen;return;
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
   b.hp=0;releaseBuildingFootprint(grid,b);entities.delete(b.id);detachBuilding(b);return;
  }
  fail("Nieznany rozkaz.");
 }
 function snapshot(side){
  return {tick,elapsed,phase,winner,reason,paused,self:side,players:sides.map(({side,nick,stock,population,housing,employed,connected,economy})=>({side,nick,stock:{...stock},population,housing,employed,connected,popularity:economy.popularity,month:economy.month})),
   civilians:sides.flatMap(s=>s.economy.villagers.map(v=>({id:s.side+"-"+v.id,side:s.side,x:v.x,y:v.y,status:v.status,role:v.role,cargo:!!v.cargo?.length}))),
   entities:[...entities.values()].filter(e=>e.hp>0).map(({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,target,gateOpen,progress,workers,waiting})=>({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,target,gateOpen,progress,workers,waiting}))};
 }
 return {get phase(){return phase;},sideOf:id=>sides.find(s=>s.id===id)?.side,advance,command,snapshot,surrender};
}
