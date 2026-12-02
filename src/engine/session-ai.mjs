import {MATCH_BUILDINGS,foodTotal,BUILD_LIMIT} from "./game-definitions.ts";
import {PRODUCTION_RECIPES} from "./economy-rules.ts";
/** Deterministic AI participant. Every effect is produced by a normal player
 * command; no resources, population or units can be granted here. */
export function advanceSessionAI(view,submit){
 const own=view.players[view.self],entities=view.entities.filter(e=>e.side===view.self);
 const buildings=entities.filter(e=>e.kind==="building"),units=entities.filter(e=>e.kind==="unit"&&e.type!=="lord");
 const keep=buildings.find(e=>e.type==="keep");if(!keep)return;
 const enemy=view.entities.find(e=>e.side!==view.self&&e.type==="lord");
 if(own.economy&&own.economy.tax!=="none"&&own.popularity<55)submit({type:"set-tax",tax:"none"});
 if(own.economy&&own.economy.ration!==1&&own.popularity>=75&&foodTotal(own.stock)>30)submit({type:"set-ration",ration:1});
 const has=type=>buildings.some(b=>b.type===type),count=type=>buildings.filter(b=>b.type===type).length;
 const active=own.economy?.worksites??[],idle=own.population-own.employed,stock=own.stock;
 const threat=view.entities.find(e=>e.side!==view.self&&e.kind==="unit"&&Math.hypot(e.x-keep.x,e.y-keep.y)<350);
 const missingWorkers=active.reduce((n,w)=>n+(w.enabled?Math.max(0,w.requiredWorkers-w.workers):0),0);
 const reserve=threat?1:Math.max(3,Math.min(6,missingWorkers+2));
 const food=foodTotal(stock),shortage=food<Math.max(20,own.population*4);
 const emergency=food<Math.max(4,own.population);
 const foodSites=new Set(["apple-orchard","hunter","dairy-farm","wheat-farm","mill","bakery"]);
 const foodProduction=active.filter(w=>w.productionType&&foodSites.has(w.productionType));
 const hasReadyFood=foodProduction.some(w=>w.enabled&&w.workers===w.requiredWorkers);
 if(emergency&&!hasReadyFood&&idle<2){
  const nonessential=active.find(w=>w.enabled&&w.workers>0&&w.productionType&&!foodSites.has(w.productionType)&&w.productionType!=="woodcutter");
  if(nonessential)submit({type:"set-worksite",building:nonessential.id,enabled:false});
 }else if(food>Math.max(40,own.population*8)&&idle>2){
  const resting=active.find(w=>!w.enabled&&w.productionType);
  if(resting)submit({type:"set-worksite",building:resting.id,enabled:true});
 }
 const candidates=[];
 const want=(type,condition)=>{if(condition&&!candidates.includes(type))candidates.push(type);};
 want("stockpile",!has("stockpile"));want("granary",!has("granary"));want("armory",!has("armory"));want("barracks",!has("barracks"));
 want("apple-orchard",!has("apple-orchard")||shortage&&count("apple-orchard")<3&&idle>missingWorkers);
 want("hunter",shortage&&!has("hunter")&&idle>missingWorkers);
 want("dairy-farm",shortage&&!has("dairy-farm")&&idle>missingWorkers);
 want("wheat-farm",shortage&&!has("wheat-farm")&&idle>=5);
 want("mill",has("wheat-farm")&&!has("mill")&&idle>=4);
 want("bakery",has("mill")&&!has("bakery")&&idle>=1);
 want("hovel",own.housing-own.population<3&&!shortage);
 want("woodcutter",!has("woodcutter")||stock.wood<80&&count("woodcutter")<3&&idle>missingWorkers);
 want("market",!has("market")&&stock.wood>=110);
 want("quarry",!has("quarry")&&stock.stone<70&&idle>=4);
 want("ox-tether",active.some(w=>w.productionType==="quarry"&&!active.some(o=>o.oxTetherFor===w.id))&&idle>=1);
 want("bowyer",!has("bowyer")&&idle>=2&&!emergency);
 want("poleturner",!has("poleturner")&&idle>=2&&!emergency);
 want("watchtower",!has("watchtower")&&stock.stone>=45&&stock.wood>=120&&!!threat);
 want("wheat-farm",!has("wheat-farm")&&idle>=6&&stock.wood>=120);
 want("mill",has("wheat-farm")&&!has("mill")&&idle>=4&&stock.wood>=60);
 want("bakery",has("mill")&&!has("bakery")&&idle>=1);
 want("hop-farm",!has("hop-farm")&&idle>=4&&own.popularity<85&&stock.wood>=100);
 want("brewery",has("hop-farm")&&!has("brewery")&&idle>=2);
 want("inn",has("brewery")&&!has("inn")&&idle>=1);
 want("iron-mine",!has("iron-mine")&&stock.wood>=150&&idle>=2);
 want("blacksmith",has("iron-mine")&&!has("blacksmith")&&idle>=1);
 want("armourer",has("iron-mine")&&!has("armourer")&&idle>=1);
 want("dairy-farm",!has("dairy-farm")&&idle>=2&&stock.wood>=100);
 want("tanner",has("dairy-farm")&&!has("tanner")&&idle>=1);
 want("chapel",own.popularity<55&&!has("chapel")&&stock.gold>=320&&idle>=1);
 want("church",!shortage&&own.popularity<65&&!has("church")&&stock.gold>=430&&idle>=3);
 want("cathedral",!shortage&&own.popularity<75&&!has("cathedral")&&stock.gold>=850&&idle>=4);
 want("well",view.fires?.some(f=>Math.hypot((f.col+.5)*25-keep.x,(f.row+.5)*25-keep.y)<650)&&!has("well")&&idle>=1);
 want("apothecary",!shortage&&threat&&stock.gold>=250&&units.filter(u=>u.hp<u.maxHp*.7).length>=4&&!has("apothecary")&&idle>reserve);
 want("stables",!shortage&&!has("stables")&&stock.gold>=650&&stock.plateArmor>=3&&stock.sword>=3);
 want("mercenary-camp",!emergency&&!!threat&&stock.bow+stock.spear===0&&stock.gold>=300&&!has("mercenary-camp"));
 want("engineer-guild",!has("engineer-guild")&&stock.gold>=250&&stock.wood>=140&&units.length>=12&&idle>=reserve+1);
 let built=false,attempts=0;
 for(const type of candidates){
  if(buildings.length>=BUILD_LIMIT||attempts>=256)break;
  const rule=MATCH_BUILDINGS[type];if(!rule||stock.wood<rule.wood||stock.stone<rule.stone||stock.gold<rule.gold)continue;
  const origins=type==="ox-tether"?buildings.filter(b=>b.type==="quarry"): [keep];
  const availableAttempts=attempts+(PRODUCTION_RECIPES[type]?.source==="oasis"?96:256);
  for(const origin of origins)for(let r=type==="ox-tether"?50:125;r<=(type==="ox-tether"?150:575)&&!built&&attempts<256;r+=25)for(let i=0;i<16&&!built&&attempts<256;i++){
   if(attempts>=availableAttempts)break;
   const a=i*Math.PI/8;attempts++;built=submit({type:"build",building:type,x:origin.x+Math.cos(a)*r,y:origin.y+Math.sin(a)*r});
  }
  if(built)break;
 }
 const market=buildings.find(b=>b.type==="market");
 const trade=(resource,direction,quantity=5)=>market&&submit({type:"trade",building:market.id,resource,quantity,direction});
 if(market){
  if(shortage&&stock.gold>=8)trade("apples","buy",stock.gold>=40?5:1);
  else if(emergency&&stock.wood>=20)trade("wood","sell");
  else if(stock.wood<35&&stock.gold>=60)trade("wood","buy");
  else if(stock.stone<25&&stock.gold>=100)trade("stone","buy");
  else if(stock.wood>250&&stock.gold<200)trade("wood","sell");
 }
 if(!built)for(const storage of own.economy?.storages??[])if(storage.usedSlots>=storage.capacitySlots-5&&stock.wood>=100&&stock.stone>=40){submit({type:"expand-storage",building:storage.id});break;}
 if(own.popularity>=67&&stock.gold<250&&own.economy?.tax==="none"&&foodTotal(stock)>own.population*3)submit({type:"set-tax",tax:"low"});
 if(own.popularity<70&&food>=Math.max(1,own.population*.8)&&own.economy?.ration!==1.5)submit({type:"set-ration",ration:1.5});
 const barracks=buildings.find(b=>b.type==="barracks");
 if(barracks&&(!emergency||threat)&&idle>reserve+(built?1:0)&&units.length<36&&(threat||stock.gold>100)){
  if(stock.horse>0&&stock.plateArmor>0&&stock.sword>0&&stock.gold>=150)submit({type:"recruit",building:barracks.id,unit:"knights"});
  else if(own.stock.bow>=1&&own.stock.gold>=12)submit({type:"recruit",building:barracks.id,unit:"archers"});
  else if(own.stock.spear>=1)submit({type:"recruit",building:barracks.id,unit:"spearmen"});
 }
 const guild=buildings.find(b=>b.type==="engineer-guild");
 const engineer=units.find(u=>u.type==="engineers"&&!u.siegeJobId);
 if(engineer&&own.stock.wood>=100&&own.stock.gold>=160)submit({type:"construct-siege",engineer:engineer.id,machine:"catapult"});
 else if(guild&&idle>reserve+1&&own.stock.gold>=230&&!units.some(u=>u.type==="engineers"||u.type==="catapult"))submit({type:"recruit",building:guild.id,unit:"engineers"});
 const readyArchers=units.filter(u=>["archers","crossbowmen"].includes(u.type)&&!u.garrisonId);
 const tower=buildings.find(b=>["watchtower","towers","tower-defense","tower-square","tower-round"].includes(b.type)&&!units.some(u=>u.garrisonId===b.id));if(tower&&readyArchers.length)submit({type:"garrison",ids:readyArchers.slice(0,2).map(u=>u.id),building:tower.id});
 if(threat&&units.length){const ready=units.filter(u=>!u.siegeJobId&&!u.siegeBuildRemaining&&!u.garrisonId&&!["engineers","laddermen","catapult","trebuchet","ram","siege-tower"].includes(u.type));if(ready.length)submit({type:"attack",ids:ready.map(u=>u.id),target:threat.id});for(const b of buildings.filter(b=>["dog-kennel","oil-cauldron","tar-pit"].includes(b.type)))submit({type:"special",building:b.id});}
 else if(enemy&&units.length>=20&&own.population>=8&&stock.gold>=50&&view.tick%300===0){const ready=units.filter(u=>!u.siegeJobId&&!u.siegeBuildRemaining&&!u.garrisonId&&u.type!=="engineers");const siege=ready.filter(u=>["catapult","trebuchet","ram"].includes(u.type)),army=ready.filter(u=>!siege.includes(u));if(army.length)submit({type:"attack",ids:army.map(u=>u.id),target:enemy.id});const keepTarget=view.entities.find(e=>e.side===enemy.side&&e.type==="keep");if(siege.length&&keepTarget)submit({type:"attack",ids:siege.map(u=>u.id),target:keepTarget.id});}
 const damaged=buildings.find(e=>e.hp<e.maxHp*0.75);if(damaged)submit({type:"repair",building:damaged.id});
}
