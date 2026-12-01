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
 const sides=players.map((p,side)=>({side,id:p.id,nick:p.nick,stock:createMatchStock(),population:12,housing:20,employed:0,popProgress:0,connected:true}));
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
   if(foodTotal(s.stock)>0){s.stock.gold=Math.min(99999,s.stock.gold+1.4*STEP);let need=s.population*0.018*STEP;for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS)){if(!r.food)continue;const n=Math.min(need,s.stock[id]);s.stock[id]-=n;need-=n;}s.popProgress+=STEP;}
   s.employed=0;
   if(s.popProgress>=8&&s.population<s.housing){s.population++;s.popProgress=0;}
   if(s.population>=s.housing)s.popProgress=0;
  }
  const units=live.filter(e=>e.kind==="unit");
  const ordered=units.length?units.slice(routeCursor%units.length).concat(units.slice(0,routeCursor%units.length)):units;
  routeCursor+=8;
  for(const e of live.filter(e=>e.kind==="building")){
   if(e.hp<=0)continue;
   const rule=MATCH_BUILDINGS[e.type],s=sides[e.side];
   if(rule.production){
    const recipe=productionCycle(rule.production,e.output);
    e.workers=Math.min(recipe.workers,Math.max(0,s.population-s.employed));s.employed+=e.workers;
    const ox=recipe.requiresOx&&!live.some(o=>o.side===e.side&&o.hp>0&&o.type==="ox-tether"&&distance(o,e)<300);
    const input=recipe.input;
    e.waiting=e.workers<recipe.workers?"Brak pracowników":ox?"Brak wołu":input&&s.stock[input.resource]<input.amount?"Brak surowca":!live.some(o=>o.side===e.side&&o.hp>0&&MATCH_BUILDINGS[o.type]?.storage===recipe.output.storage)?"Brak magazynu":"";
    if(!e.waiting){
     e.progress+=STEP;
     if(e.progress+1e-8>=recipe.cycleSeconds){e.progress=0;e.cycles++;
      if(input)s.stock[input.resource]-=input.amount;
      for(const batch of productionBatch(rule.production,e.cycles,e.output))s.stock[batch.resource]=Math.min(99999,s.stock[batch.resource]+batch.amount);
     }
    }
   }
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
    releaseBuildingFootprint(grid,e);const r=MATCH_BUILDINGS[e.type];if(r.housing)sides[e.side].housing=Math.max(8,sides[e.side].housing-r.housing);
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
   if(!buildingAt(c.building,side,c.x,c.y))fail("Pole zajęte lub niedostępne.");
   s.stock.wood-=rule.wood;s.stock.stone-=rule.stone;s.stock.gold-=rule.gold;s.housing+=rule.housing??0;return;
  }
  if(c.type==="recruit"){
   if(!has(MATCH_UNITS,c.unit))fail("Nieznany typ jednostki.");
   const recipe=MATCH_UNITS[c.unit],b=find(c.building);
   if(!b||b.side!==side||b.kind!=="building"||b.hp<=0||MATCH_BUILDINGS[b.type]?.source!==recipe.source)fail("Wymagany własny budynek rekrutacji.",403);
   if(owned(side,"unit").length>=MAX_UNITS)fail("Limit jednostek.");
   const req=[...recipe.requirements,...(c.unit==="knights"?["horse"]:[])];
   if(s.population-s.employed<1||s.stock.gold<recipe.goldCost||req.some(r=>s.stock[r]<1))fail("Brak złota, mieszkańców lub wyposażenia.");
   if(!spawn(c.unit,side,b))fail("Brak miejsca przy budynku.");
   s.population--;s.stock.gold-=recipe.goldCost;for(const r of req)s.stock[r]--;return;
  }
  if(c.type==="output"){
   const b=find(c.building);
   if(!b||b.side!==side||!OUTPUT_VARIANTS[b.type]?.includes(c.resource))fail("Nieprawidłowy warsztat lub produkt.",403);
   b.output=c.resource;return;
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
   const n=c.quantity,price=marketQuote(c.resource,n,c.direction);if(price===undefined)fail("Nieprawidłowa transakcja.");
   if(c.direction==="buy"){
    if(s.stock.gold<price||!owned(side,"building").some(o=>MATCH_BUILDINGS[o.type].storage===r.storage))fail("Brak złota lub magazynu.");
    s.stock.gold-=price;s.stock[c.resource]+=n;
   }else{if(s.stock[c.resource]<n)fail("Brak towaru.");s.stock.gold+=price;s.stock[c.resource]-=n;}return;
  }
  if(c.type==="repair"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||b.hp>=b.maxHp)fail("Nieprawidłowa naprawa.");
   if([...entities.values()].some(e=>e.side!==side&&e.kind==="unit"&&e.hp>0&&distance(e,b)<150))fail("Odpędź przeciwnika przed naprawą.");
   const rule=MATCH_BUILDINGS[b.type],cost=calculateRepairCost(b.type==="keep"?{wood:0,stone:30,gold:0}:rule,b.hp,b.maxHp);
   if(!cost)fail("Nieprawidłowa naprawa.");const {wood,stone,gold}=cost;
   if(s.stock.wood<wood||s.stock.stone<stone||s.stock.gold<gold)fail("Brak surowców na naprawę.");
   s.stock.wood-=wood;s.stock.stone-=stone;s.stock.gold-=gold;b.hp=b.maxHp;return;
  }
  if(c.type==="demolish"){
   const b=find(c.building);if(!b||b.side!==side||b.kind!=="building"||b.type==="keep")fail("Nie można rozebrać tej budowli.",403);
   b.hp=0;releaseBuildingFootprint(grid,b);entities.delete(b.id);s.housing=Math.max(8,s.housing-(MATCH_BUILDINGS[b.type].housing??0));return;
  }
  fail("Nieznany rozkaz.");
 }
 function snapshot(side){
  return {tick,elapsed,phase,winner,reason,paused,self:side,players:sides.map(({side,nick,stock,population,housing,employed,connected})=>({side,nick,stock:{...stock},population,housing,employed,connected})),
   entities:[...entities.values()].filter(e=>e.hp>0).map(({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,target,gateOpen,progress,workers,waiting})=>({id,side,kind,type,x,y,hp,maxHp,size,width,height,output,target,gateOpen,progress,workers,waiting}))};
 }
 return {get phase(){return phase;},sideOf:id=>sides.find(s=>s.id===id)?.side,advance,command,snapshot,surrender};
}
