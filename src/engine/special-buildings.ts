/** Data and deterministic mechanics for castle services, defenses and special buildings. */
import type { TeutonicAssetKind } from "./teutonic-art.ts";
export interface SpecialBuildingSpec {
  name:string; art:TeutonicAssetKind; glyph:string; wood:number; stone:number; gold:number;
  width:number; height:number; health:number; note:string; passable?:boolean;
  range?:number; damage?:number; interval?:number;
  capacity?:number;
}
export const SPECIAL_BUILDINGS = {
  stairs:{name:"Schody",art:"wall",glyph:"╱",wood:0,stone:10,gold:0,width:1,height:1,health:150,passable:true,note:"Schody przy murze: umożliwiają wejście piechoty na sąsiadujący mur."},
  towers:{name:"Wieżyczka obwodowa",art:"watchtower",glyph:"♜",wood:0,stone:25,gold:0,width:4,height:4,health:320,range:300,damage:12,interval:1.2,capacity:3,note:"Mała wieża obronna; może przyjąć trzech żołnierzy."},
  "tower-defense":{name:"Wieża obronna",art:"watchtower",glyph:"▣",wood:0,stone:40,gold:0,width:5,height:5,health:500,range:340,damage:16,interval:1.3,capacity:5,note:"Pięć miejsc dla załogi obronnej."},
  "tower-square":{name:"Wieża kwadratowa",art:"watchtower",glyph:"▦",wood:0,stone:60,gold:0,width:6,height:6,health:750,range:380,damage:20,interval:1.4,capacity:8,note:"Ciężka wieża z ośmioma miejscami na załogę."},
  "tower-round":{name:"Wieża okrągła",art:"watchtower",glyph:"◉",wood:0,stone:80,gold:0,width:6,height:6,health:1000,range:420,damage:24,interval:1.5,capacity:10,note:"Najwytrzymalsza wieża z dziesięcioma miejscami na załogę."},
  barracks:{name:"Koszary",art:"barracks",glyph:"⚔",wood:0,stone:15,gold:0,width:5,height:5,health:350,note:"Rekrutacja europejskich żołnierzy z wyposażeniem."},
  "engineer-guild":{name:"Gildia inżynierów",art:"smithy",glyph:"⚒",wood:10,stone:0,gold:100,width:5,height:5,health:180,note:"Rekrutacja inżynierów i drabiniarzy."},
  "diggers-guild":{name:"Gildia kopaczy",art:"poleturner",glyph:"⛏",wood:10,stone:0,gold:100,width:5,height:5,health:180,note:"Rekrutacja kopaczy. Rozkaz ataku na fortyfikację uruchamia czasochłonny podkop."},
  stables:{name:"Stajnie",art:"stables",glyph:"♞",wood:20,stone:0,gold:400,width:6,height:6,health:200,capacity:4,note:"Hoduje do czterech koni; każdy rycerz wymaga jednego konia."},
  "dog-kennel":{name:"Klatka z psami",art:"camp",glyph:"🐕",wood:10,stone:0,gold:100,width:3,height:3,health:100,range:125,damage:14,interval:0.65,capacity:4,note:"Uwolnij psy w pobliżu wroga. Klatka odnawia zapas po czasie."},
  "tar-pit":{name:"Dół ze smołą",art:"pitch",glyph:"◉",wood:0,stone:0,gold:0,width:1,height:1,health:60,passable:true,note:"Zużywa jedną beczkę smoły. Zapala się po trafieniu ognistą strzałą."},
  "wolf-pit":{name:"Wilczy dół",art:"garden",glyph:"╳",wood:6,stone:0,gold:0,width:1,height:1,health:60,passable:true,damage:90,note:"Jednorazowa pułapka: rani przeciwnika wchodzącego na pole."},
  braizer:{name:"Koksownik",art:"camp",glyph:"🔥",wood:0,stone:0,gold:20,width:1,height:1,health:80,passable:true,range:75,note:"Pobliskie jednostki z łukami wystrzeliwują ogniste strzały."},
  "oil-cauldron":{name:"Kocioł z olejem",art:"smithy",glyph:"♨",wood:10,stone:0,gold:100,width:4,height:4,health:120,range:90,damage:60,interval:4,note:"Inżynier w pobliżu i beczka smoły pozwalają wylać płonący olej na wroga."},
  apothecary:{name:"Apteka",art:"infirmary",glyph:"⚕",wood:10,stone:0,gold:100,width:6,height:6,health:160,range:150,interval:2,note:"Zatrudnia medyka, który dociera do rannych jednostek i je leczy."},
  well:{name:"Studnia",art:"well",glyph:"🪣",wood:10,stone:5,gold:0,width:3,height:3,health:140,range:150,interval:1,note:"Pracownik niesie wodę do pożarów w pobliżu."},
  "water-pot":{name:"Zbiornik wodny",art:"well",glyph:"🏺",wood:10,stone:0,gold:50,width:4,height:4,health:80,range:200,interval:0.5,note:"Pracownik gasi pożary na większym obszarze."}
} satisfies Record<string,SpecialBuildingSpec>;
export type SpecialBuildingType=keyof typeof SPECIAL_BUILDINGS;
export const OIL_PREPARATION_SECONDS=1.2;
export function specialBuildingType(id:string):SpecialBuildingType|undefined {
  const match=/^special-(.+)-\d+$/.exec(id);
  const key=match?.[1]??id;
  return Object.hasOwn(SPECIAL_BUILDINGS,key)?key as SpecialBuildingType:undefined;
}
export function specialSpec(id:string):SpecialBuildingSpec|undefined {
  const type=specialBuildingType(id);
  return type?SPECIAL_BUILDINGS[type]:undefined;
}
export function specialCostText(spec:SpecialBuildingSpec):string {
  return [spec.wood&&spec.wood+" drewna",spec.stone&&spec.stone+" kamienia",spec.gold&&spec.gold+" złota"].filter(Boolean).join(" · ")||"0 złota";
}
export function horseStockAfter(stock:number, progress:number, delta:number, cap=4, seconds=30):{stock:number;progress:number} {
  const current=Math.max(0,Math.min(cap,Math.floor(stock)));
  if(current>=cap)return {stock:cap,progress:0};
  const elapsed=Math.max(0,progress)+Math.max(0,delta);
  const next=Math.min(cap,current+Math.floor(elapsed/seconds));
  return {stock:next,progress:next>=cap?0:elapsed%seconds};
}
export function isMountedClass(unitClass:string|undefined):boolean {
  return ["knights","horse-archers","cavalry","scouts"].includes(unitClass??"");
}
export function canGarrisonClass(unitClass:string|undefined):boolean {
  return !isMountedClass(unitClass)&&!["villagers","priests","messengers","catapult","trebuchet","ram","siege-tower"].includes(unitClass??"");
}
export function withinRadius(a:{x:number;y:number},b:{x:number;y:number},radius:number):boolean {
  return (a.x-b.x)**2+(a.y-b.y)**2<=radius**2;
}

const DEFAULT_CROWN={height:2,rangeCells:4,visionCells:12,damageTaken:.65};
const CROWNS:Record<string,typeof DEFAULT_CROWN>={
 keep:{height:25,rangeCells:0,visionCells:8,damageTaken:1},
 "wall-low":{height:1,rangeCells:2,visionCells:9,damageTaken:.78},
 "wall-high":{height:2,rangeCells:3,visionCells:10,damageTaken:.66},
 watchtower:{height:2,rangeCells:3,visionCells:11,damageTaken:.72},
 towers:{height:2.5,rangeCells:3.5,visionCells:12,damageTaken:.68},
 "tower-defense":{height:3,rangeCells:4,visionCells:13,damageTaken:.62},
 "tower-square":{height:3.5,rangeCells:5,visionCells:14,damageTaken:.55},
 "tower-round":{height:4,rangeCells:6,visionCells:15,damageTaken:.48},
};
export function crownProfile(type:string|undefined){
 return type&&Object.hasOwn(CROWNS,type)?CROWNS[type]!:DEFAULT_CROWN;
}
