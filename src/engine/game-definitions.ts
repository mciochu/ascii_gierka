import { RECRUITMENT_RECIPES } from "./warfare.ts";
import { SPECIAL_BUILDINGS,type SpecialBuildingSpec } from "./special-buildings.ts";
import { RESOURCE_DEFINITIONS,PRODUCTION_RECIPES,STAGE4_BUILD_COSTS,PRODUCTION_VARIANTS,type ResourceId,type ProductionType,type StorageType } from "./economy-rules.ts";
import {TOWN_BUILD_COSTS,WATCHTOWER_COST,WATCHTOWER_HEALTH} from "./town-rules.ts";
import {FORTIFICATION_COSTS,FORTIFICATION_HEALTH} from "./fortifications.ts";
import {buildingPlacementSpec} from "./placement.ts";
import {storageBuildCost} from "./logistics.ts";
import {BUILD_CATEGORIES} from "./build-catalog.ts";
export const MATCH_MAP = {id:"frontier",name:"Zamek graniczny",size:200} as const;
export type Resource = ResourceId|"gold"|"horse";
export type Stock = Record<Resource,number>;
export type Side=number;
export const BUILD_LIMIT=70, BUILD_TERRITORY=650, UNIT_LIMIT=500;
export function canonicalBuildingId(id:string):string{return id==="mercenary-post"?"mercenary-camp":id==="good-things"?"good":id==="bad-things"?"bad":id;}
export interface NetBuildingRule {
 name:string;glyph:string;wood:number;stone:number;gold:number;hp:number;size:number;width:number;height:number;referenceId?:string;
 production?:ProductionType;housing?:number;source?:string;damage?:number;range?:number;interval?:number;passable?:boolean;
 category:string;storage?:StorageType;
}
const catalog=BUILD_CATEGORIES.flatMap(c=>c.items.map(i=>({...i,category:c.id})));
const build=(id:string,cost:{wood:number;stone?:number;gold:number},hp=100,extra:Partial<NetBuildingRule>={}):NetBuildingRule=>{
 const item=catalog.find(i=>i.id===(id==="mercenary-camp"?"mercenary-post":id==="good"?"good-things":id==="bad"?"bad-things":id));
 const fp=buildingPlacementSpec(id);
 return {name:item?.name??id,glyph:item?.glyph??"▣",wood:cost.wood,stone:cost.stone??0,gold:cost.gold,hp,size:Math.max(fp.width,fp.height),...fp,category:item?.category??"castle",...extra};
};
// All recipes and construction costs come from the same modules as single player.
export const MATCH_BUILDINGS:Record<string,NetBuildingRule>={
 keep:build("keep",{wood:0,gold:0},1000,{name:"Donżon",glyph:"♜"}),
 barracks:build("barracks",SPECIAL_BUILDINGS.barracks,SPECIAL_BUILDINGS.barracks.health,{source:"barracks"}),
 "mercenary-camp":build("mercenary-camp",TOWN_BUILD_COSTS["mercenary-camp"],100,{source:"mercenary"}),
 hovel:build("hovel",TOWN_BUILD_COSTS.hovel,100,{housing:8}),
 cathedral:build("cathedral",TOWN_BUILD_COSTS.cathedral,100,{source:"cathedral"}),
 ...Object.fromEntries((["chapel","church","inn","good","bad"] as const).map(id=>[id,build(id,TOWN_BUILD_COSTS[id],100)])),
 "wall-high":build("wall-high",FORTIFICATION_COSTS["wall-high"],360,{width:1,height:1,size:1}),
 "wall-low":build("wall-low",FORTIFICATION_COSTS["wall-low"],240,{width:1,height:1,size:1}),
 crenellations:build("crenellations",FORTIFICATION_COSTS.crenellations,FORTIFICATION_HEALTH.crenellations,{width:1,height:1,size:1}),
 "gate-small":build("gate-small",FORTIFICATION_COSTS["gate-small"],320,{width:1,height:1,size:1}),
 "gate-large":build("gate-large",FORTIFICATION_COSTS["gate-large"],420,{width:1,height:1,size:1}),
 ...Object.fromEntries((["moat-plan","moat","bridge","drawbridge"] as const).map(id=>[id,build(id,FORTIFICATION_COSTS[id],FORTIFICATION_HEALTH[id],{width:1,height:1,size:1})])),
 watchtower:build("watchtower",WATCHTOWER_COST,WATCHTOWER_HEALTH,{damage:12,range:280,interval:1.2}),
 ...Object.fromEntries(Object.entries(PRODUCTION_RECIPES).map(([id])=>[id,build(id,STAGE4_BUILD_COSTS[id]!,100,{production:id as ProductionType})])),
 ...Object.fromEntries((["stockpile","granary","armory"] as const).map(id=>[id,build(id,storageBuildCost(id),100,{storage:id})])),
 ...Object.fromEntries((["stockpile","granary","armory"] as const).map(id=>[id+"-module",build(id+"-module",storageBuildCost(id),100,{name:"Moduł magazynu",glyph:"▥"})])),
 market:build("market",STAGE4_BUILD_COSTS.market!,100),
 "ox-tether":build("ox-tether",STAGE4_BUILD_COSTS["ox-tether"]!,100),
 ...Object.fromEntries((Object.keys(SPECIAL_BUILDINGS).filter(id=>id!=="barracks") as (keyof typeof SPECIAL_BUILDINGS)[]).map(id=>{
 const spec:SpecialBuildingSpec=SPECIAL_BUILDINGS[id];
 return [id,build(id,spec,spec.health,{passable:spec.passable,source:id==="diggers-guild"?"diggers-guild":id==="engineer-guild"?"engineer-guild":undefined,damage:id.startsWith("tower")?spec.damage:undefined,range:spec.range,interval:spec.interval})];
 }))
};
const glyphs:Record<string,string>={archers:">",crossbowmen:"×",spearmen:"†",pikemen:"╫",macemen:"M",swordsmen:"‡",knights:"♞","arab-archers":"»",slaves:"s",assassins:"!", "horse-archers":"♞",slingers:"o","arab-swordsmen":"‡","fire-throwers":"*","black-monks":"¶",miners:"⛏",engineers:"⚒",laddermen:"H"};
export const MATCH_UNITS=Object.fromEntries(Object.entries(RECRUITMENT_RECIPES).map(([id,r])=>[id,{...r,glyph:glyphs[id]??"?"}]));
export const OUTPUT_VARIANTS:Partial<Record<string,readonly Resource[]>>=PRODUCTION_VARIANTS;
export const STOCK_LABELS=Object.fromEntries([...Object.entries(RESOURCE_DEFINITIONS).map(([id,r])=>[id,r.name]),["gold","Złoto"],["horse","Koń"]]) as Record<Resource,string>;
export function foodTotal(stock:Stock):number{return Object.entries(RESOURCE_DEFINITIONS).reduce((sum,[id,r])=>sum+(r.food?stock[id as Resource]:0),0);}
export function createMatchStock():Stock{
 const stock=Object.fromEntries(Object.keys(RESOURCE_DEFINITIONS).map(id=>[id,0])) as Stock;
 return Object.assign(stock,{gold:600,wood:340,stone:210,apples:200,bow:8,crossbow:4,spear:8,pike:4,mace:4,sword:4,leatherArmor:6,plateArmor:6,horse:2});
}
export interface MatchEntity {id:string;side:Side;kind:"unit"|"building";type:string;x:number;y:number;hp:number;maxHp:number;size:number;width?:number;height?:number;footprintLayout?:string;campfire?:{x:number;y:number};output?:Resource;target?:string;gateOpen?:boolean;progress?:number;workers?:number;waiting?:string;garrisonId?:string;platformId?:string;heightZ?:number;crenellated?:boolean;workProgress?:number;specialStock?:number;storageParentId?:string;storageModuleSlots?:number;siegeBuildRemaining?:number;siegeJobId?:string;miningTargetId?:string;miningProgress?:number;crownRemaining?:number}
export interface MatchEntity {waypoints?:{x:number;y:number}[]}
export interface MatchEconomyView {foodDisabled?:ResourceId[];tax:import("./simulation.ts").TaxLevel;ration:import("./simulation.ts").RationLevel;marketOrders:import("./logistics.ts").MarketThresholds;report?:{modifiers:import("./simulation.ts").PopularityModifiers;monthlyHistory:import("./simulation.ts").MonthlyReport[];fear:number;blessedShare:number;foodTypes:number;unemployed:number;spawnProgress:number;campfire:{x:number;y:number}};worksites:{id:string;enabled:boolean;productionType?:ProductionType;x:number;y:number;workers:number;requiredWorkers:number;progress:number;waiting:string;inputBuffer?:Partial<Record<ResourceId,number>>;pendingOutputs?:{resource:ResourceId;amount:number}[];activeOutputVariant?:ResourceId;oxTetherFor?:string|null}[];storages:{id:string;capacitySlots:number;usedSlots:number;inventory:Partial<Record<ResourceId,number>>;stacks?:import("./logistics.ts").StorageStack[];modules?:import("./logistics.ts").StorageModule[];layoutVersion?:2;committedSlots?:number}[]}
/** Opponent views carry zero placeholders for private economy totals and omit economy details. */
export interface MatchPlayer {economy?:MatchEconomyView;side:Side;nick:string;eliminated?:boolean;controller?:"human"|"ai";stock:Stock;population:number;housing:number;connected:boolean;employed:number;popularity:number;month:number}
export interface MatchCivilian {id:string;side:Side;x:number;y:number;status:string;role:string;cargo:boolean;cargoResource?:ResourceId;ox?:boolean}
export interface ProjectileView {id:string;x:number;y:number;heightZ?:number;worldZ?:number;progress?:number;vx?:number;vy?:number;vz?:number;kind?:import("./projectiles.ts").ProjectileKind;angle:number;incendiary:boolean}
export interface MatchSnapshot {scenario?:import("../maps/session-scenarios.ts").ScenarioConfig;tick:number;elapsed:number;phase:"playing"|"finished";winner:Side|"draw"|null;reason:string;paused:boolean;self:Side;objectCount?:number;players:MatchPlayer[];entities:MatchEntity[];civilians:MatchCivilian[];projectiles?:ProjectileView[];fires?:import("./fire-system.ts").FireCellSave[]}
export type MatchCommand =
 | {type:"move";ids:string[];x:number;y:number;queued?:boolean;formation?:import("./movement.ts").Formation}
 | {type:"attack";ids:string[];target:string}
 | {type:"stop";ids:string[]}
 | {type:"attack-move"|"patrol";ids:string[];x:number;y:number;formation?:import("./movement.ts").Formation}
 | {type:"stance";ids:string[];stance:"stand-ground"|"defensive"|"aggressive"}
 | {type:"build";building:string;x:number;y:number}
 | {type:"build-line";building:"wall-high"|"wall-low"|"crenellations"|"moat-plan";start:{x:number;y:number};end:{x:number;y:number};atomic?:boolean;pattern?:import("./construction.ts").BuildPattern}
 | {type:"recruit";unit:string;building:string;quantity?:number}
 | {type:"output";building:string;resource:Resource}
 | {type:"demolish";building:string}
 | {type:"expand-storage";building:string;x?:number;y?:number}
 | {type:"construct-siege";engineer:string;machine:import("./siege.ts").SiegeMachine}
 | {type:"undo-build"}
 | {type:"gate";building:string}
 | {type:"trade";building:string;resource:Resource;quantity:1|5;direction:"buy"|"sell"}
 | {type:"repair";building:string}
 | {type:"garrison";ids:string[];building:string;point?:{x:number;y:number}}
 | {type:"moat";ids:string[];building:string;mode:"dig"|"fill"}
 | {type:"special";building:string}
 | {type:"set-tax";tax:import("./simulation.ts").TaxLevel}
 | {type:"set-ration";ration:import("./simulation.ts").RationLevel}
 | {type:"set-food-enabled";building:string;resource:ResourceId;enabled:boolean}
 | {type:"set-worksite";building:string;enabled:boolean}
 | {type:"set-market-order";building:string;resource:ResourceId;buy?:number;sell?:number}
 | {type:"release-garrison";building:string}
 | {type:"surrender"};
