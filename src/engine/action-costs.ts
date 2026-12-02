import {MATCH_BUILDINGS,MATCH_UNITS,STOCK_LABELS,canonicalBuildingId,type Resource,type Stock} from "./game-definitions.ts";
import {STORAGE_MODULE_COST} from "./logistics.ts";
import {calculateRepairCost} from "./town-rules.ts";
import {SIEGE_MACHINES,type SiegeMachine} from "./siege.ts";
export type ActionCost=Partial<Record<Resource,number>>;
export function buildingCost(id:string):ActionCost|null{
 const type=canonicalBuildingId(id);if(type==="crenellations")return {stone:5};
 if(!Object.hasOwn(MATCH_BUILDINGS,type)||type==="keep"||type==="moat"||type.endsWith("-module"))return null;
 const r=MATCH_BUILDINGS[type]!;return {wood:r.wood,stone:r.stone,gold:r.gold,...(type==="tar-pit"?{pitch:1}:{})};
}
export function recruitCost(id:string):ActionCost|null{
 if(!Object.hasOwn(MATCH_UNITS,id))return null;const r=MATCH_UNITS[id as keyof typeof MATCH_UNITS];return {gold:r.goldCost,...Object.fromEntries([...r.requirements,...(id==="knights"?["horse"]:[])].map(k=>[k,1]))};
}
export function repairCost(id:string,hp:number,maxHp:number):ActionCost|null{
 const r=MATCH_BUILDINGS[id];if(!r)return null;return calculateRepairCost(id==="keep"?{wood:0,stone:30,gold:0}:r,hp,maxHp)??null;
}
export function siegeCost(id:SiegeMachine):ActionCost{const r=SIEGE_MACHINES[id];return {wood:r.wood,gold:r.gold};}
export const storageExpansionCost:ActionCost={...STORAGE_MODULE_COST};
export function costRows(cost:ActionCost,stock:Stock,count=1){
 return (Object.entries(cost) as [Resource,number][]).filter(([,n])=>n>0).map(([resource,n])=>{const required=n*count,available=stock[resource]??0;return {resource,required,available,missing:Math.max(0,required-available)};});
}
export function amount(n:number):string{return String(Math.round(n*100)/100);}
export function shortageMessage(cost:ActionCost,stock:Stock,count=1):string{
 const missing=costRows(cost,stock,count).filter(r=>r.missing>1e-8);return missing.length?"Brakuje: "+missing.map(r=>STOCK_LABELS[r.resource]+" "+amount(r.missing)).join(", "):"";
}
export function affordableCount(cost:ActionCost,stock:Stock,limit=64):number{return Math.max(0,Math.min(limit,...costRows(cost,stock).map(r=>Math.floor(r.available/r.required))));}
export function costText(cost:ActionCost):string{return (Object.entries(cost) as [Resource,number][]).filter(([,n])=>n>0).map(([r,n])=>STOCK_LABELS[r]+": "+amount(n)).join(" · ")||"Bez kosztu";}

export function multiplyCost(cost:ActionCost,count:number):ActionCost{return Object.fromEntries(Object.entries(cost).map(([k,n])=>[k,n*count]));}
