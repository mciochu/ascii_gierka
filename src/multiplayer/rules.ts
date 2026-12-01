import { RECRUITMENT_RECIPES } from "../engine/warfare.ts";
import { SPECIAL_BUILDINGS } from "../engine/special-buildings.ts";
export const MATCH_MAP = {id:"frontier",name:"Zamek graniczny",size:200} as const;
export type Resource = "gold"|"wood"|"stone"|"food"|"bow"|"crossbow"|"spear"|"pike"|"mace"|"sword"|"leatherArmor"|"plateArmor"|"horse";
export type Stock = Record<Resource,number>;
export type Side=0|1;
export interface NetBuildingRule {
 name:string;glyph:string;wood:number;stone:number;gold:number;hp:number;size:number;
 output?:Resource;rate?:number;housing?:number;source?:string;damage?:number;range?:number;
}
export const MATCH_BUILDINGS:Record<string,NetBuildingRule>={
 keep:{name:"Donżon",glyph:"♜",wood:0,stone:0,gold:0,hp:1000,size:5},
 barracks:{name:"Koszary",glyph:"⚔",wood:0,stone:15,gold:0,hp:350,size:4,source:"barracks"},
 "mercenary-camp":{name:"Obóz najemników",glyph:"⚑",wood:0,stone:0,gold:150,hp:220,size:3,source:"mercenary"},
 hovel:{name:"Chata",glyph:"⌂",wood:6,stone:0,gold:0,hp:100,size:2,housing:8},
 woodcutter:{name:"Drwal",glyph:"T",wood:30,stone:0,gold:0,hp:120,size:3,output:"wood",rate:3},
 quarry:{name:"Kamieniołom",glyph:"▧",wood:50,stone:10,gold:0,hp:180,size:3,output:"stone",rate:2},
 "apple-orchard":{name:"Sad",glyph:"♣",wood:25,stone:0,gold:0,hp:120,size:4,output:"food",rate:3},
 bowyer:{name:"Łuczarz",glyph:">",wood:35,stone:0,gold:0,hp:130,size:3,output:"bow",rate:0.14},
 poleturner:{name:"Tokarz",glyph:"†",wood:30,stone:0,gold:0,hp:130,size:3,output:"spear",rate:0.14},
 blacksmith:{name:"Kowal",glyph:"⚒",wood:35,stone:10,gold:0,hp:150,size:3,output:"sword",rate:0.1},
 armourer:{name:"Płatnerz",glyph:"▣",wood:35,stone:10,gold:0,hp:150,size:3,output:"plateArmor",rate:0.1},
 tanner:{name:"Garbarnia",glyph:"◇",wood:35,stone:0,gold:0,hp:130,size:3,output:"leatherArmor",rate:0.12},
 stables:{name:"Stajnie",glyph:"♞",wood:20,stone:0,gold:400,hp:200,size:4,output:"horse",rate:1/30},
 "wall-high":{name:"Mur",glyph:"▥",wood:0,stone:10,gold:0,hp:250,size:1},
 watchtower:{name:"Wieża strażnicza",glyph:"♜",wood:70,stone:30,gold:0,hp:320,size:2,damage:12,range:300},
 "tower-square":{name:"Wieża kwadratowa",glyph:"▦",wood:0,stone:SPECIAL_BUILDINGS["tower-square"].stone,gold:0,hp:750,size:4,damage:20,range:380},
 market:{name:"Rynek",glyph:"◈",wood:80,stone:15,gold:0,hp:150,size:3,output:"gold",rate:2}
};
const glyphs:Record<string,string>={archers:">",crossbowmen:"×",spearmen:"†",pikemen:"╫",macemen:"M",swordsmen:"‡",knights:"♞","arab-archers":"»",slaves:"s",assassins:"!", "horse-archers":"♞",slingers:"o","arab-swordsmen":"‡","fire-throwers":"*"};
// Combat-only classes for this first network ruleset. Support and siege abilities are not advertised.
export const MATCH_UNITS=Object.fromEntries(Object.entries(RECRUITMENT_RECIPES).filter(([id])=>Object.hasOwn(glyphs,id)).map(([id,r])=>[id,{...r,glyph:glyphs[id]!}]));
export const OUTPUT_VARIANTS:Record<string,readonly Resource[]>={bowyer:["bow","crossbow"],poleturner:["spear","pike"],blacksmith:["sword","mace"]};
export const STOCK_LABELS:Record<Resource,string>={gold:"złoto",wood:"drewno",stone:"kamień",food:"żywność",bow:"łuk",crossbow:"kusza",spear:"włócznia",pike:"pika",mace:"maczuga",sword:"miecz",leatherArmor:"skóra",plateArmor:"zbroja",horse:"koń"};
export interface MatchEntity {id:string;side:Side;kind:"unit"|"building";type:string;x:number;y:number;hp:number;maxHp:number;size:number;output?:Resource;target?:string}
export interface MatchPlayer {side:Side;nick:string;stock:Stock;population:number;housing:number;connected:boolean}
export interface MatchSnapshot {tick:number;elapsed:number;phase:"playing"|"finished";winner:Side|"draw"|null;reason:string;paused:boolean;self:Side;players:MatchPlayer[];entities:MatchEntity[]}
export type MatchCommand =
 | {type:"move";ids:string[];x:number;y:number}
 | {type:"attack";ids:string[];target:string}
 | {type:"stop";ids:string[]}
 | {type:"build";building:string;x:number;y:number}
 | {type:"recruit";unit:string;building:string}
 | {type:"output";building:string;resource:Resource}
 | {type:"demolish";building:string}
 | {type:"surrender"};
