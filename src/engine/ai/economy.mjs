import {MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS} from "../game-definitions.ts";
import {buildingCost,recruitCost,shortageMessage} from "../action-costs.ts";
import {PRODUCTION_RECIPES,RESOURCE_DEFINITIONS,marketQuote,productionOutput} from "../economy-rules.ts";
import {canStoreResource} from "../logistics.ts";
import {SIEGE_MACHINES} from "../siege.ts";
import {armyRole,distance,isFort} from "./analysis.mjs";

const producers=new Map();
for(const [type,recipe] of Object.entries(PRODUCTION_RECIPES)){
 for(const resource of new Set([recipe.output.resource,recipe.byproduct?.resource,...(OUTPUT_VARIANTS[type]??[])])){
  if(resource)producers.set(resource,type);
 }
}
producers.set("horse","stables");
const recruitSources=new Map(Object.entries(MATCH_BUILDINGS).filter(([,b])=>b.source).map(([id,b])=>[b.source,id]));
const townWorkers={chapel:1,church:1,cathedral:1,inn:1,well:1,"water-pot":1,apothecary:1,"ox-tether":1};

export function planEconomy(w,a,profile,offer){
 const {side,stock,buildings,units,keep,threat,enemy,enemies,has,count,state}=w;
 const {economy,sites,stores,idle,vacancies,reserve,pressure,emergency,food,forecast,pending,cargo,trend,shortages}=a;
 const preferences=profile.personality;
 const upkeep=60+preferences.economicFocus*8;
 const operational=s=>s.enabled!==false&&!/Brak źródła|Brak dostępnej drogi|nie ma drogi/.test(s.waitingReason??"");
 const stockSoon=r=>(stock[r]??0)+(pending[r]??0)+(cargo[r]??0);
 const canAfford=price=>price&&!shortageMessage(price,stock);
 const build=(type,priority,deps=[],reason)=>{
  const workers=PRODUCTION_RECIPES[type]?.workers??townWorkers[type]??0;
  if(workers>0&&idle<workers+Math.min(vacancies,2))return;
  const price=buildingCost(type);if(!price)return;
  offer({type:"build",building:type},priority,"economy","build:"+type,{cost:price,depends:deps,workers,reason});
 };
 const market=buildings.find(b=>b.type==="market");
 function trade(resource,direction,priority){
  const def=RESOURCE_DEFINITIONS[resource];
  if(!market||!def?.buyPrice)return;
  const quantity=(direction==="buy"?stock.gold>=marketQuote(resource,5,"buy")&&stores.some(s=>canStoreResource(s.store,resource,5)):stock[resource]>=5)?5:1;
  if(direction==="buy"&&(!stores.some(s=>canStoreResource(s.store,resource,quantity))||stock.gold<marketQuote(resource,quantity,"buy")))return;
  if(direction==="sell"&&stock[resource]<quantity)return;
  offer({type:"trade",building:market.id,resource,direction,quantity},priority+preferences.tradePreference*4);
 }
 function supply(resource,minimum,priority,visited=new Set()){
  if(stockSoon(resource)>=minimum||visited.has(resource))return;
  visited.add(resource);
  const type=producers.get(resource),storage=RESOURCE_DEFINITIONS[resource]?.storage,recipe=PRODUCTION_RECIPES[type];
  if(storage&&!has(storage)){build(storage,priority+3);return;}
  if(!type){trade(resource,"buy",priority-10);return;}
  const existing=sites.filter(s=>s.productionType===type),workerSite=existing.find(operational);
  if(recipe?.input&&stockSoon(recipe.input.resource)<recipe.input.amount){
   supply(recipe.input.resource,recipe.input.amount,priority+1,visited);
   if(!workerSite)return;
  }
  if(!has(type))build(type,priority,recipe?.input?[recipe.input.resource]:[],
   {kind:"supply",resource,target:minimum,available:stockSoon(resource),blocker:shortages[resource]?.cause});
  else if(recipe?.requiresOx&&workerSite&&!sites.some(s=>s.oxTetherFor===workerSite.id))build("ox-tether",priority+6);
  else if(!workerSite&&existing.some(s=>s.enabled===false)&&idle>0){
   const site=existing.find(s=>s.enabled===false);
   offer({type:"set-worksite",building:site.id,enabled:true},priority);
  }else if(type!=="stables"&&!workerSite){
   trade(resource,"buy",priority-7);
  }else if(workerSite&&OUTPUT_VARIANTS[type]?.includes(resource)&&!existing.some(s=>operational(s)&&productionOutput(type,s.outputVariant)===resource)&&
    (workerSite.productionProgress??0)<.1){
   offer({type:"output",building:workerSite.id,resource},priority);
  }
 }
 for(const type of ["stockpile","granary","armory","barracks"])if(!has(type))build(type,type==="granary"?94:79);
 if(economy.tax!=="none"&&(economy.popularity<60||emergency))offer({type:"set-tax",tax:"none"},91);
 else if(economy.tax==="none"&&economy.popularity>=75&&stock.gold<380&&!pressure)offer({type:"set-tax",tax:"low"},67);
 if(emergency&&economy.ration>0.5)offer({type:"set-ration",ration:.5},92);
 else if(food>=Math.max(3,side.population*.25)&&economy.popularity<55&&economy.ration<1.5)offer({type:"set-ration",ration:1.5},90);
 else if(!pressure&&economy.ration<1)offer({type:"set-ration",ration:1},84);
 else if(!pressure&&food>side.population*3&&economy.popularity<68&&economy.ration===1)offer({type:"set-ration",ration:1.5},74);
 else if(pressure&&economy.ration>1&&economy.popularity>=55)offer({type:"set-ration",ration:1},87);

 const housingPressure=side.housing-side.population<=3||vacancies>idle&&side.housing-side.population<=5;
 if(housingPressure&&!emergency)build("hovel",76+preferences.expansion*4);
 const hungry=pressure||!has("apple-orchard");
 if(hungry){
  const foodSites=sites.filter(s=>RESOURCE_DEFINITIONS[PRODUCTION_RECIPES[s.productionType]?.output.resource]?.food);
  const readyFood=foodSites.some(s=>operational(s)&&s.workerIds.length>=s.requiredWorkers);
  if(emergency&&!readyFood){
   const starvingSite=foodSites.find(s=>s.enabled===false);
   if(starvingSite)offer({type:"set-worksite",building:starvingSite.id,enabled:true},97);
   const essential=s=>s.productionType==="woodcutter"||foodSites.includes(s)||["mill","wheat-farm"].includes(s.productionType);
   const release=sites.find(s=>s.enabled!==false&&s.workerIds.length&&!essential(s));
   if(release&&(idle<=Math.max(1,vacancies)||side.population<9)){
    offer({type:"set-worksite",building:release.id,enabled:false},96);
   }
  }else if(!pressure&&idle>reserve+2){
   const paused=sites.find(s=>s.enabled===false&&s.productionType&&stockSoon(productionOutput(s.productionType,s.outputVariant))<12);
   if(paused)offer({type:"set-worksite",building:paused.id,enabled:true},50);
  }
  if(!stores.some(s=>s.store.type==="granary")||stores.some(s=>s.store.type==="granary"&&s.free>0)){
   if(!has("apple-orchard")||count("apple-orchard")<4&&foodSites.filter(s=>s.productionType==="apple-orchard"&&operational(s)).every(s=>s.workerIds.length))build("apple-orchard",emergency?95:89);
   if(!has("hunter"))build("hunter",88);
   if(!has("dairy-farm"))build("dairy-farm",83);
  }
  if(idle>=3&&stock.wood>=45)supply("bread",Math.max(4,side.population),86);
  if(forecast<side.population){
   trade("apples","buy",91);
   if(stock.gold<30){
    const sale=Object.keys(RESOURCE_DEFINITIONS).find(r=>stock[r]>=({beer:10,bow:10,spear:10,stone:65,pitch:6,wood:70}[r]??Infinity));
    if(sale)trade(sale,"sell",94);
   }
  }
 }

 const woodSites=sites.filter(s=>s.productionType==="woodcutter");
 const supplyWood=stockSoon("wood")<Math.max(55,75-12*trend.wood);
 if(supplyWood||!woodSites.length){
  supply("wood",80,82);
  if(woodSites.length>0&&woodSites.length<3&&woodSites.every(s=>operational(s)&&s.workerIds.length&& !/pełny/.test(s.waitingReason??""))&&
   stores.some(s=>s.store.type==="stockpile"&&canStoreResource(s.store,"wood",4)))build("woodcutter",81);
  if(stock.wood<35)trade("wood","buy",84);
 }
 if(!emergency&&stock.wood>=70&&!market)build("market",upkeep+(stock.gold<150?8:0));
 if(stock.wood>155&&stock.gold<240&&!emergency)trade("wood","sell",upkeep+4);
 if(stock.gold<130&&!emergency){
  const sale=["beer","bow","spear","pike","stone"].find(r=>stock[r]>= (r==="stone"?100:12));
  if(sale)trade(sale,"sell",upkeep);
 }
 if(!emergency&&(stock.stone<85||w.mode==="ai-castle"))supply("stone",100,threat.level?78:upkeep);
 if(stock.stone<25&&!emergency)trade("stone","buy",75);
 for(const entry of stores){
  const {store,free,building}=entry;
  if(!building)continue;
  const blocked=sites.some(s=>PRODUCTION_RECIPES[s.productionType]?.output.storage===store.type&&/pełny lub niedostępny/.test(s.waitingReason??""));
  const incoming=Object.entries(pending).some(([resource,n])=>n>0&&RESOURCE_DEFINITIONS[resource]?.storage===store.type);
  if(free>Math.max(0,store.capacitySlots*.05)||!blocked&&!incoming)continue;
  if(stores.some(other=>other!==entry&&other.store.type===store.type&&other.free>free))continue;
  offer({type:"expand-storage",building:store.id},blocked?85:71,"economy","storage:"+store.id,{cost:{wood:MATCH_BUILDINGS[store.type].wood}});
 }
 for(const b of buildings.filter(b=>b.hp<b.maxHp*.76)){
  offer({type:"repair",building:b.id},b===keep?99:isFort(b)?76:65);
 }
 if(emergency)return;
 if(economy.popularity<83&&idle>2&&stock.wood>85){
  supply("beer",4,57);
  if(stock.beer>=2&&!has("inn"))build("inn",67,["beer"]);
 }
 if(economy.popularity<65&&stock.gold>=260&&!has("chapel"))build("chapel",68);
 if(economy.popularity<75&&stock.gold>=480&&!has("church"))build("church",56);
 if(economy.popularity<76&&stock.gold>200&&!has("good"))build("good",49);
 if(economy.popularity>=96&&stock.wood<75&&stock.gold>250&&!has("bad"))build("bad",36);
 const fires=w.fires.filter(f=>distance({x:(f.col+.5)*w.grid.tileWidth,y:(f.row+.5)*w.grid.tileHeight},keep)<600).length;
 if(fires&&!has("well"))build("well",88);
 if(fires>=2&&!has("water-pot"))build("water-pot",79);
 if(threat.level>=2&&units.filter(u=>u.hp<u.maxHp*.65).length>=4&&!has("apothecary"))build("apothecary",70);
 if(threat.level&&stock.wood>=55){
  if(!has("wolf-pit"))build("wolf-pit",67);
  if(stock.gold>230&&!has("dog-kennel"))build("dog-kennel",62);
  if(stock.pitch<2)supply("pitch",2,54);
  if(stock.pitch>=1&&units.some(u=>armyRole(u)==="archer")&&!has("braizer"))build("braizer",52);
  if(stock.pitch>=1&&has("braizer")&&!has("tar-pit"))build("tar-pit",51);
  if(stock.pitch>=1&&units.some(u=>u.type==="engineers")&&!has("oil-cauldron"))build("oil-cauldron",49);
 }
 if(w.mode==="ai-economy"||w.mode==="ai-castle"||!enemy)return;
 const enemyForts=enemies.filter(b=>b.side===enemy.side&&isFort(b));
 const siege=enemyForts.length>=2||enemies.some(b=>b.side===enemy.side&&b.type==="keep")&&w.tick>=3000;
 const desired=Math.min(w.maxUnits-1,Math.max(26,Math.round(side.housing*(.9+preferences.aggression)),threat.foes.length+8));
 const forces={};
 for(const unit of units)forces[armyRole(unit)]=(forces[armyRole(unit)]??0)+1;
 const scored=Object.entries(MATCH_UNITS).filter(([id])=>!["engineers","miners","laddermen"].includes(id)).map(([id,recipe])=>{
  const role=armyRole({type:id,unitClass:id}),price=recruitCost(id);
  const wanted=profile.army[role]*(Math.max(12,units.length+1));
  const adjustment=threat.foes.some(u=>armyRole(u)==="cavalry")&&["pikemen","crossbowmen"].includes(id)?1:0;
  const value=wanted-(forces[role]??0)*1.25+adjustment+(role==="special"&&siege?1:0);
  return {id,recipe,price,value,building:buildings.find(b=>MATCH_BUILDINGS[b.type].source===recipe.source)};
 }).sort((a,b)=>b.value-a.value||a.price.gold-b.price.gold);
 if(units.length<desired){
  for(const candidate of scored.filter(c=>c.value>=0).slice(0,8)){
   const {building,price,id,recipe,value}=candidate;
   if(building&&idle>reserve&&(stock.gold-price.gold>45||threat.level>=3)&&canAfford(price)){
    offer({type:"recruit",building:building.id,unit:id},53+Math.min(16,value*2)+threat.level*5,"economy","recruit:"+id,{cost:price});
   }else if(!building&&idle>reserve&&stock.gold>=Math.max(200,price.gold*3)&&value>=1){
    const type=recruitSources.get(recipe.source);if(type)build(type,52+Math.min(9,value));
   }else if(building){
    for(const [resource,amount] of Object.entries(price))if(resource!=="gold")supply(resource,amount,57+Math.min(7,value));
   }
  }
 }
 if(!has("bowyer")&&stock.wood>80)build("bowyer",59);
 if(!has("poleturner")&&stock.wood>85)build("poleturner",58);
 if(!siege||units.length<9)return;
 const machine=preferences.siegePreference>.7&&enemyForts.length>5?"trebuchet":enemyForts.some(b=>b.type.startsWith("gate-"))&&stock.gold<160?"ram":"catapult";
 const spec=SIEGE_MACHINES[machine],guild=buildings.find(b=>b.type==="engineer-guild");
 if(!guild){if(stock.gold>=180)build("engineer-guild",65);return;}
 if(enemyForts.some(b=>b.type==="wall-high")&&idle>reserve&&!units.some(u=>u.type==="laddermen")&&stock.gold>160){
  offer({type:"recruit",building:guild.id,unit:"laddermen"},61);
 }
 const engineers=units.filter(u=>u.type==="engineers"&&!u.siegeJobId&&!u.garrisonId);
 if(!units.some(u=>u.type===machine)){
  if(engineers.length<spec.crew&&idle>reserve)offer({type:"recruit",building:guild.id,unit:"engineers"},64);
  else if(engineers.length>=spec.crew)offer({type:"construct-siege",engineer:engineers[0].id,machine},67);
 }
 const diggers=buildings.find(b=>b.type==="diggers-guild");
 if(!diggers&&stock.gold>240)build("diggers-guild",54);
 else if(diggers&&idle>reserve&&!units.some(u=>u.type==="miners"))offer({type:"recruit",building:diggers.id,unit:"miners"},58);
}
