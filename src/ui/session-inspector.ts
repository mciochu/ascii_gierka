import {createActionIcon} from "./action-icons";
import type {GameEntity} from "../engine/world";
import {canonicalBuildingId,MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS,STOCK_LABELS,type MatchCommand,type MatchSnapshot,type Resource} from "../engine/game-definitions";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES,type ResourceId} from "../engine/economy-rules";
import {SIEGE_MACHINES,type SiegeMachine} from "../engine/siege";
import {MARKET_TARGET_MAX} from "../engine/logistics";
const pages=new WeakMap<HTMLElement,{selection:string,page:number,resource:string}>();
export const sessionBuildingId=canonicalBuildingId;
export function supportedBuild(id:string):boolean{return id==="crenellations"||(sessionBuildingId(id)!=="keep"&&sessionBuildingId(id)!=="moat"&&Object.hasOwn(MATCH_BUILDINGS,sessionBuildingId(id)));}

/** One command inspector for local and remote GameSession runtimes. */
export function renderSessionInspector(panel:HTMLElement,selection:GameEntity[],snapshot:MatchSnapshot,send:(c:MatchCommand)=>void,attackMove:()=>void):void{
 const selectionKey=selection.map(e=>e.id).join(",");
 const prior=pages.get(panel);const ui=prior?.selection===selectionKey?prior:{selection:selectionKey,page:0,resource:"wood"};pages.set(panel,ui);
 panel.replaceChildren();
 const own=snapshot.players[snapshot.self]!,disabled=snapshot.paused||snapshot.phase!=="playing";
 const info=document.createElement("div");info.className="order-summary";
 const label=document.createElement("span");label.textContent=selection.length===1?selection[0]!.name:selection.length+" obiektów";
 const hp=document.createElement("meter");hp.min=0;hp.max=100;hp.value=selection.reduce((s,e)=>s+100*e.health/Math.max(1,e.maxHealth),0)/Math.max(1,selection.length);
 info.append(label,hp);panel.append(info);
 const pager=document.createElement("span");pager.className="session-action-pager";info.append(pager);
 const actions=document.createElement("div");actions.className="order-grid";panel.append(actions);
 const buttons:HTMLButtonElement[]=[];
 function paginate(){const count=Math.max(1,Math.ceil(buttons.length/5));ui.page=Math.max(0,Math.min(ui.page,count-1));actions.replaceChildren(...buttons.slice(ui.page*5,ui.page*5+5));pager.replaceChildren();if(count>1){for(const [title,delta] of [["‹",-1],["›",1]] as const){const b=document.createElement("button");b.type="button";b.textContent=title;b.setAttribute("aria-label",delta<0?"Poprzednie rozkazy":"Następne rozkazy");b.disabled=ui.page+delta<0||ui.page+delta>=count;b.onclick=()=>{ui.page+=delta;paginate();};pager.append(b);if(delta===-1)pager.append(`${ui.page+1}/${count}`);}}}
 function button(icon:string,name:string,fn:()=>void,off=false,tag?:string){
  const b=document.createElement("button");b.type="button";b.title=name;b.disabled=disabled||off;
  const glyph=document.createElement("span"),text=document.createElement("small");glyph.append(createActionIcon(tag??icon));text.textContent=name;b.append(glyph,text);b.addEventListener("click",fn);
  if(tag)b.dataset.netRecruit=tag;buttons.push(b);paginate();
 }
 const units=selection.filter(e=>e.team==="player"&&e.kind==="unit"&&e.unitClass!=="dogs").slice(0,64);
 const single=units.length===1&&selection.length===1?units[0]:undefined;
 const unitRecord=single&&snapshot.entities.find(e=>e.id===single.id);
 if(unitRecord?.miningTargetId){label.textContent="Podkop · "+Math.floor((unitRecord.miningProgress??0)/12*100)+"%";}
 if(unitRecord?.crownRemaining){label.textContent="Przejście po murze · "+unitRecord.crownRemaining+" pól";}
 if(unitRecord?.siegeBuildRemaining||unitRecord?.siegeJobId){label.textContent="Budowa machiny · "+(unitRecord.siegeBuildRemaining?Math.ceil(unitRecord.siegeBuildRemaining)+" s":"inżynier zajęty");return;}
 if(single?.unitClass==="engineers"){for(const [id,spec] of Object.entries(SIEGE_MACHINES))button(spec.glyph,spec.label+" · "+spec.gold,()=>send({type:"construct-siege",engineer:single.id,machine:id as SiegeMachine}),own.stock.gold<spec.gold||own.stock.wood<spec.wood);}
 if(units.length){button("✋","Stop",()=>send({type:"stop",ids:units.map(u=>u.id)}));button("➶","Atak w ruchu",attackMove);for(const [icon,label,stance] of [["■","Utrzymaj pozycję","stand-ground"],["♜","Obronna","defensive"],["⚔","Agresywna","aggressive"]] as const)button(icon,label,()=>send({type:"stance",ids:units.map(u=>u.id),stance}));return;}
 const e=selection[0];if(selection.length!==1||!e||e.team!=="player")return;
 const record=snapshot.entities.find(r=>r.id===e.id);if(!record||record.kind!=="building")return;
 const rule=MATCH_BUILDINGS[record.type];if(!rule)return;
 const worksite=own.economy?.worksites.find(w=>w.id===e.id);
 if(rule.production){
  const recipe=PRODUCTION_RECIPES[rule.production],detail=document.createElement("p");detail.className="session-detail";const percent=Math.min(100,Math.floor(100*(worksite?.progress??0)/recipe.cycleSeconds));detail.textContent="Pracownicy "+(record.workers??0)+"/"+recipe.workers+" · "+(record.waiting||"Produkcja")+" · "+percent+"% · "+STOCK_LABELS[worksite?.activeOutputVariant??record.output??recipe.output.resource];detail.title=detail.textContent+" | Wejście: "+(Object.entries(worksite?.inputBuffer??{}).map(([id,n])=>STOCK_LABELS[id as Resource]+" "+Math.floor(n??0)).join(", ")||"—")+" | Gotowe: "+(worksite?.pendingOutputs?.map(o=>STOCK_LABELS[o.resource]+" "+o.amount).join(", ")||"—");panel.prepend(detail);
 }
 if(rule.source){
  for(const [id,r] of Object.entries(MATCH_UNITS).filter(([,r])=>r.source===rule.source)){
   const req=[...r.requirements,...(id==="knights"?["horse"]:[])];
   button(r.glyph,r.label+" · "+r.goldCost,()=>send({type:"recruit",building:e.id,unit:id}),own.population-own.employed<1||own.stock.gold<r.goldCost||req.some(k=>own.stock[k as Resource]<1),id);
  }
 }
 if(worksite&&!rule.production){const detail=document.createElement("p");detail.className="session-detail";detail.textContent="Pracownicy "+worksite.workers+"/"+worksite.requiredWorkers+" · "+(worksite.waiting||(worksite.enabled?"Aktywny":"Wstrzymano"))+(record.type==="inn"?" · Piwo "+(Math.floor((worksite.inputBuffer?.beer??0)*100)/100):"");detail.title=detail.textContent;panel.prepend(detail);}
 if(worksite)button(worksite.enabled?"Ⅱ":"▶",worksite.enabled?"Wstrzymaj":"Wznów",()=>send({type:"set-worksite",building:e.id,enabled:!worksite.enabled}));
 for(const resource of OUTPUT_VARIANTS[record.type]??[])button("⚒",STOCK_LABELS[resource],()=>send({type:"output",building:e.id,resource}));
 if(record.type.startsWith("gate-")||record.type==="drawbridge")button("╫",record.gateOpen?"Zamknij":"Otwórz",()=>send({type:"gate",building:e.id}));
 if(e.health<e.maxHealth)button("＋","Napraw",()=>send({type:"repair",building:e.id}));
 if(rule.storage){
  const storage=own.economy?.storages.find(s=>s.id===e.id);const detail=document.createElement("p");detail.className="session-detail";detail.title=Object.entries(storage?.inventory??{}).map(([id,n])=>STOCK_LABELS[id as Resource]+" "+Math.floor(n??0)).join(" · ");detail.textContent="Pojemność: "+(storage?.usedSlots??0)+"/"+(storage?.capacitySlots??0)+" pól · "+(detail.title||"Pusty magazyn");panel.prepend(detail);
  button("＋","Rozbuduj",()=>send({type:"expand-storage",building:e.id}),own.stock.wood<40||own.stock.stone<15);
 }
 if(record.type==="market"){
  const control=document.createElement("select");control.setAttribute("aria-label","Towar");for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS)){if(!r.buyPrice)continue;const option=document.createElement("option");option.value=id;option.textContent=r.name+" · "+r.buyPrice+"/"+r.sellPrice;control.append(option);}control.value=ui.resource;if(!control.value)control.selectedIndex=0;panel.prepend(control);
  const thresholds=document.createElement("div");thresholds.className="session-market-thresholds";const buy=document.createElement("input"),sell=document.createElement("input");for(const [input,name] of [[buy,"Kup do"],[sell,"Sprzedaj ponad"]] as const){input.type="number";input.min="0";input.max=String(MARKET_TARGET_MAX);input.step="1";input.placeholder=name;input.setAttribute("aria-label",name);thresholds.append(input);}const apply=document.createElement("button");apply.textContent="Ustaw";apply.type="button";apply.disabled=disabled;thresholds.append(apply);control.after(thresholds);
  function updateThresholds(){ui.resource=control.value;const t=own.economy?.marketOrders[control.value as ResourceId];buy.value=t?.buy===undefined?"":String(t.buy);sell.value=t?.sell===undefined?"":String(t.sell);}control.onchange=updateThresholds;updateThresholds();apply.onclick=()=>{if(!buy.reportValidity()||!sell.reportValidity())return;send({type:"set-market-order",building:e.id,resource:control.value as ResourceId,buy:buy.value===""?undefined:Number(buy.value),sell:sell.value===""?undefined:Number(sell.value)});};
  for(const direction of ["buy","sell"] as const)for(const quantity of [1,5] as const)button(direction==="buy"?"＋":"−",(direction==="buy"?"Kup ":"Sprzedaj ")+quantity,()=>send({type:"trade",building:e.id,resource:control.value as Resource,quantity,direction}));
 }
 if(["watchtower","wall-high","wall-low","towers","tower-defense","tower-square","tower-round"].includes(record.type))button("↘","Wyprowadź załogę",()=>send({type:"release-garrison",building:e.id}));
 if(record.type==="stables"||record.type==="dog-kennel"){const detail=document.createElement("p");detail.textContent=(record.type==="stables"?"Konie: ":"Psy: ")+(record.specialStock??0)+"/4";panel.prepend(detail);}
 if(["dog-kennel","oil-cauldron","tar-pit"].includes(record.type))button("⚒",record.type==="dog-kennel"?"Uwolnij psy":record.type==="oil-cauldron"?"Wylej olej":"Podpal",()=>send({type:"special",building:e.id}));
 if(record.type!=="keep")button("×","Rozbierz",()=>{if(confirm("Rozebrać budynek?"))send({type:"demolish",building:e.id});});
}
