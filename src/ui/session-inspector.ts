import {recruitCost,repairCost,siegeCost,shortageMessage,costText,multiplyCost,affordableCount,type ActionCost} from "../engine/action-costs";
import {renderCost} from "./cost-display";
import {createActionIcon} from "./action-icons";
import type {GameEntity} from "../engine/world";
import {canonicalBuildingId,MATCH_BUILDINGS,MATCH_UNITS,UNIT_LIMIT,OUTPUT_VARIANTS,STOCK_LABELS,type MatchCommand,type MatchSnapshot,type Resource} from "../engine/game-definitions";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES,marketQuote,type ResourceId} from "../engine/economy-rules";
import {SIEGE_MACHINES,type SiegeMachine} from "../engine/siege";
import {MARKET_TARGET_MAX,storageBuildCost,STORAGE_MODULE_CAPACITY} from "../engine/logistics";
import {specialSpec} from "../engine/special-buildings";
import {garrisonCapacity} from "../engine/battle";
const pages=new WeakMap<HTMLElement,{selection:string,page:number,resource:string,tab:"actions"|"details",detailPage:number,quantity:1|5}>();
export const sessionBuildingId=canonicalBuildingId;
export function supportedBuild(id:string):boolean{return id==="crenellations"||(sessionBuildingId(id)!=="keep"&&sessionBuildingId(id)!=="moat"&&Object.hasOwn(MATCH_BUILDINGS,sessionBuildingId(id)));}

/** One command inspector for local and remote GameSession runtimes. */
export function renderSessionInspector(panel:HTMLElement,selection:GameEntity[],snapshot:MatchSnapshot,send:(c:MatchCommand)=>void,attackMove:()=>void,patrol:()=>void):void{
 const selectionKey=selection.map(e=>e.id).join(",");
 const prior=pages.get(panel);const ui=prior?.selection===selectionKey?prior:{selection:selectionKey,page:0,resource:"wood",tab:"actions" as const,detailPage:0,quantity:1 as const};pages.set(panel,ui);
 panel.replaceChildren();
 const own=snapshot.players[snapshot.self]!,disabled=snapshot.paused||snapshot.phase!=="playing";
 const info=document.createElement("div");info.className="order-summary";
 const label=document.createElement("span");label.className="session-selection-label";label.textContent=selection.length===1?selection[0]!.name:selection.length+" obiektów";
 const hp=document.createElement("meter");hp.min=0;hp.max=100;hp.value=selection.reduce((s,e)=>s+100*e.health/Math.max(1,e.maxHealth),0)/Math.max(1,selection.length);
 info.append(label,hp);panel.append(info);
 const pager=document.createElement("span");pager.className="session-action-pager";info.append(pager);
 const actions=document.createElement("div");actions.className="order-grid";panel.append(actions);
 const buttons:HTMLButtonElement[]=[],details:HTMLElement[]=[],controls:HTMLElement[]=[];
 const tabs=document.createElement("button");tabs.type="button";tabs.className="session-detail-toggle";tabs.hidden=true;tabs.onclick=()=>{tabs.blur();ui.tab=ui.tab==="actions"?"details":"actions";paginate();};info.insertBefore(tabs,pager);
 const detailGrid=document.createElement("div");detailGrid.className="session-detail-grid";panel.append(detailGrid);
 function detail(name:string,value:string|number,icon?:string){const cell=document.createElement("div"),k=document.createElement("small"),v=document.createElement("b");k.textContent=name;if(icon)k.prepend(createActionIcon(icon));v.textContent=String(value);cell.append(k,v);details.push(cell);}
 const qty=(n:number|undefined)=>String(Math.round((n??0)*100)/100);
 function paginate(){
  tabs.hidden=details.length===0;tabs.textContent=ui.tab==="details"?"Rozkazy":"Dane";tabs.setAttribute("aria-label",ui.tab==="details"?"Pokaż rozkazy":"Pokaż szczegóły");tabs.setAttribute("aria-pressed",String(ui.tab==="details"));
  if(!details.length)ui.tab="actions";
  const showDetails=ui.tab==="details",perPage=showDetails?4:5,count=Math.max(1,Math.ceil((showDetails?details.length:buttons.length)/perPage)),key=showDetails?"detailPage":"page";
  ui[key]=Math.max(0,Math.min(ui[key],count-1));actions.hidden=showDetails;detailGrid.hidden=!showDetails;
  actions.replaceChildren(...buttons.slice(ui.page*5,ui.page*5+5));detailGrid.replaceChildren(...details.slice(ui.detailPage*4,ui.detailPage*4+4));
  for(const control of controls)control.hidden=showDetails;
  pager.replaceChildren();if(count>1){for(const [,delta] of [["‹",-1],["›",1]] as const){const b=document.createElement("button");b.type="button";b.append(createActionIcon(delta<0?"ui:left":"ui:right"));b.setAttribute("aria-label",delta<0?"Poprzednia strona":"Następna strona");b.disabled=ui[key]+delta<0||ui[key]+delta>=count;b.onclick=()=>{b.blur();ui[key]+=delta;paginate();};pager.append(b);if(delta===-1)pager.append(`${ui[key]+1}/${count}`);}}
 }

 function button(icon:string,name:string,fn:()=>void,off=false,tag?:string,reason="Brak wymaganych zasobów lub pracowników.",price?:ActionCost){
  const b=document.createElement("button");b.type="button";b.title=name+(disabled?" · Rozgrywka wstrzymana lub zakończona.":off?" · "+reason:"");b.disabled=disabled||off;b.setAttribute("aria-label",b.title);
  const glyph=document.createElement("span"),text=document.createElement("small");glyph.append(createActionIcon(tag?"unit:"+tag:icon));text.textContent=name;b.append(glyph,text);if(price){const cost=document.createElement("div");renderCost(cost,price,own.stock);b.append(cost);b.title+=" · "+costText(price);b.setAttribute("aria-label",b.title);}if(disabled||off){const hint=document.createElement("small");hint.className="session-action-reason";hint.textContent=disabled?"Wstrzymano":price&&reason.includes("Brakuje:")?(reason.includes("Brak chłopów")?"Brak chłopów i zasobów":"Brak zasobów"):reason==="Brak wymaganych zasobów lub pracowników."?"Brak zasobów":reason;b.append(hint);}b.addEventListener("click",()=>{b.blur();fn();});
  if(tag)b.dataset.netRecruit=tag;buttons.push(b);paginate();return b;
 }
 const units=selection.filter(e=>e.team==="player"&&e.kind==="unit"&&e.unitClass!=="dogs");
 const single=units.length===1&&selection.length===1?units[0]:undefined;
 const unitRecord=single&&snapshot.entities.find(e=>e.id===single.id);if(unitRecord)label.prepend(createActionIcon("unit:"+unitRecord.type));
 if(unitRecord?.miningTargetId){label.textContent="Podkop · "+Math.floor((unitRecord.miningProgress??0)/12*100)+"%";}
 if(unitRecord?.crownRemaining){label.textContent="Przejście po murze · "+unitRecord.crownRemaining+" pól";}
 if(unitRecord?.siegeBuildRemaining||unitRecord?.siegeJobId){label.textContent="Budowa machiny · "+(unitRecord.siegeBuildRemaining?Math.ceil(unitRecord.siegeBuildRemaining)+" s":"inżynier zajęty");return;}
 if(single?.unitClass==="engineers"){for(const [id,spec] of Object.entries(SIEGE_MACHINES))button("unit:"+id,spec.label,()=>send({type:"construct-siege",engineer:single.id,machine:id as SiegeMachine}),!!shortageMessage(siegeCost(id as SiegeMachine),own.stock),undefined,shortageMessage(siegeCost(id as SiegeMachine),own.stock),siegeCost(id as SiegeMachine));}
 if(units.length){button("cmd:stop","Stop",()=>send({type:"stop",ids:units.map(u=>u.id)}));button("ui:attack-move","Atak w ruchu",attackMove);button("ui:pan","Patrol",patrol);for(const [icon,label,stance] of [["ui:stand-ground","Utrzymaj pozycję","stand-ground"],["ui:stance-defensive","Obronna","defensive"],["ui:stance-aggressive","Agresywna","aggressive"]] as const)button(icon,label,()=>send({type:"stance",ids:units.map(u=>u.id),stance}));return;}
 const e=selection[0];if(selection.length!==1||!e||e.team!=="player")return;
 const record=snapshot.entities.find(r=>r.id===e.id);if(!record||record.kind!=="building")return;
 const rule=MATCH_BUILDINGS[record.type];if(!rule)return;
 const worksite=own.economy?.worksites.find(w=>w.id===e.id);
 const spec=specialSpec(record.type),capacity=garrisonCapacity(e);
 const health=document.createElement("span");health.dataset.sessionHealth="";health.textContent=qty(e.health)+"/"+qty(e.maxHealth)+" HP";label.replaceChildren(createActionIcon(record.type,rule.category),health);
 detail("Wytrzymałość",qty(e.health)+"/"+qty(e.maxHealth)+" HP","ui:health");details[0]!.querySelector("b")!.dataset.sessionHealth="";detail("Rozmiar",(record.width??record.size)+" × "+(record.height??record.size),"ui:footprint");
 if(rule.housing)detail("Miejsca mieszkalne","+"+rule.housing,"ui:housing");
 if(capacity)detail("Załoga",String(snapshot.entities.filter(u=>u.garrisonId===e.id).length),"ui:population");
 if(record.crenellated)detail("Blanki","Wzmocnione");if(record.gateOpen!==undefined)detail("Brama",record.gateOpen?"Otwarta":"Zamknięta",record.gateOpen?"ui:gate-open":"ui:gate-close");
 if(record.storageParentId)detail("Rozbudowa","+"+(record.storageModuleSlots??STORAGE_MODULE_CAPACITY)+" pól");
 if(spec?.range)detail("Zasięg",Math.round(spec.range/25)+" pól","ui:range");
 if(rule.production){
  const recipe=PRODUCTION_RECIPES[rule.production],percent=Math.min(100,Math.floor(100*(worksite?.progress??0)/recipe.cycleSeconds));
  detail("Pracownicy",(record.workers??0)+"/"+recipe.workers,"ui:population");detail("Stan",record.waiting||(worksite?.enabled===false?"Wstrzymano":"Produkcja"),worksite?.enabled===false?"cmd:pause":record.waiting?"ui:warning":"ui:progress");detail("Postęp",percent+"%","ui:progress");label.append(document.createTextNode(" · "+percent+"%"));const product=worksite?.activeOutputVariant??record.output??recipe.output.resource;detail("Produkt",STOCK_LABELS[product],"res:"+product);
  if(recipe.input)detail("Potrzebuje",STOCK_LABELS[recipe.input.resource]+" × "+recipe.input.amount,"res:"+recipe.input.resource);
  for(const [id,n] of Object.entries(worksite?.inputBuffer??{}))detail("Wejście · "+STOCK_LABELS[id as Resource],qty(n),"res:"+id);
  for(const o of worksite?.pendingOutputs??[])detail("Gotowe · "+STOCK_LABELS[o.resource],qty(o.amount),"res:"+o.resource);

 }
 if(rule.source){
  const quantity=document.createElement("button");quantity.type="button";quantity.className="recruit-quantity";quantity.textContent="×"+ui.quantity;quantity.title="Zmień liczbę rekrutowanych jednostek (1/5)";quantity.setAttribute("aria-label",quantity.title);quantity.onclick=()=>{ui.quantity=ui.quantity===1?5:1;renderSessionInspector(panel,selection,snapshot,send,attackMove,patrol);};info.insertBefore(quantity,tabs);controls.push(quantity);
  const remaining=Math.max(0,UNIT_LIMIT-snapshot.entities.filter(r=>r.side===snapshot.self&&r.kind==="unit").length);
  for(const [id,r] of Object.entries(MATCH_UNITS).filter(([,r])=>r.source===rule.source)){
   const unitPrice=recruitCost(id)!,max=affordableCount(unitPrice,own.stock,Math.min(remaining,Math.max(0,own.population-own.employed))),count=Math.max(1,Math.min(ui.quantity,max)),price=multiplyCost(unitPrice,count),lack=shortageMessage(price,own.stock),reason=[remaining<1?"Limit jednostek":"",own.population-own.employed<1?"Brak chłopów":"",lack].filter(Boolean).join(" · ");
   const b=button(id,r.label+(count>1?" ×"+count:""),()=>send({type:"recruit",building:e.id,unit:id,quantity:count}),!!reason,id,reason,price);b.title+=" · Zasoby i mieszkańcy na "+max+" (wolne miejsce sprawdza silnik)";
  }
 }
 if(worksite?.waiting)label.title=worksite.waiting;
 if(worksite&&!rule.production){detail("Pracownicy",worksite.workers+"/"+worksite.requiredWorkers,"ui:population");detail("Stan",worksite.waiting||(worksite.enabled?"Aktywny":"Wstrzymano"),!worksite.enabled?"cmd:pause":worksite.waiting?"ui:warning":"ui:work-active");if(record.type==="inn")detail("Piwo",qty(worksite.inputBuffer?.beer),"res:beer");}

 if(worksite)button(worksite.enabled?"cmd:pause":"cmd:play",worksite.enabled?"Wstrzymaj":"Wznów",()=>send({type:"set-worksite",building:e.id,enabled:!worksite.enabled}));
 for(const resource of OUTPUT_VARIANTS[record.type]??[])button("res:"+resource,STOCK_LABELS[resource],()=>send({type:"output",building:e.id,resource}));
 if(record.type.startsWith("gate-")||record.type==="drawbridge")button(record.gateOpen?"ui:gate-close":"ui:gate-open",record.gateOpen?"Zamknij":"Otwórz",()=>send({type:"gate",building:e.id}));
 if(e.health<e.maxHealth){const cost=repairCost(record.type,e.health,e.maxHealth)??{},lack=shortageMessage(cost,own.stock);button("ui:repair","Napraw",()=>send({type:"repair",building:e.id}),!!lack,undefined,lack,cost);}
 if(rule.storage||record.storageParentId){
  const root=record.storageParentId??e.id,rootType=record.type.replace(/-module$/,"") as import("../engine/logistics").StorageType,price=storageBuildCost(rootType);
  const storage=own.economy?.storages.find(s=>s.id===root);detail("Pojemność",qty(storage?.usedSlots??0)+"/"+(storage?.capacitySlots??0)+" "+(storage?.layoutVersion===2&&rootType!=="stockpile"?"szt.":"stosów"),"cmd:storage");if(storage?.committedSlots!==undefined)detail("Z dostawami",qty(storage.committedSlots)+"/"+storage.capacitySlots);for(const [id,n] of Object.entries(storage?.inventory??{}))detail(STOCK_LABELS[id as Resource],qty(n));

  if(rootType==="granary"){
   const enabledFood=(["apples","meat","cheese","bread"] as const).filter(r=>!own.economy?.foodDisabled?.includes(r));
   const available=enabledFood.reduce((n,r)=>n+own.stock[r],0),perResident=({0:0,.5:.1,1:.2,1.5:.32,2:.4} as Record<number,number>)[own.economy?.ration??1]??.2;
   const perMonth=own.population*perResident;detail("Żywność na",perMonth>0?qty(available/perMonth)+" mies.":"Racje wyłączone");
   for(const resource of ["apples","meat","cheese","bread"] as const){const enabled=enabledFood.includes(resource);button("res:"+resource,(enabled?"Jedz: ":"Chroń: ")+STOCK_LABELS[resource],()=>send({type:"set-food-enabled",building:root,resource,enabled:!enabled}));}
  }
  button("ui:expand","Dostaw magazyn",()=>send({type:"expand-storage",building:root}),!!shortageMessage(price,own.stock),undefined,shortageMessage(price,own.stock),price);
 }
 if(record.type==="market"){
  const control=document.createElement("select");control.setAttribute("aria-label","Towar");for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS)){if(!r.buyPrice)continue;const option=document.createElement("option");option.value=id;option.textContent=r.name+" · "+r.buyPrice+"/"+r.sellPrice;control.append(option);}control.value=ui.resource;if(!control.value)control.selectedIndex=0;control.className="session-market-resource";const marketControls=document.createElement("div");marketControls.className="session-market-controls";marketControls.append(control);panel.prepend(marketControls);controls.push(marketControls);
  const thresholds=document.createElement("div");thresholds.className="session-market-thresholds";const buy=document.createElement("input"),sell=document.createElement("input");for(const [input,name] of [[buy,"Kup do"],[sell,"Sprzedaj ponad"]] as const){input.type="number";input.min="0";input.max=String(MARKET_TARGET_MAX);input.step="1";input.placeholder=name;input.setAttribute("aria-label",name);thresholds.append(input);}const apply=document.createElement("button");apply.textContent="Ustaw";apply.type="button";apply.disabled=disabled;thresholds.append(apply);marketControls.append(thresholds);
  function updateThresholds(){ui.resource=control.value;const t=own.economy?.marketOrders[control.value as ResourceId];buy.value=t?.buy===undefined?"":String(t.buy);sell.value=t?.sell===undefined?"":String(t.sell);}control.onchange=updateThresholds;updateThresholds();apply.onclick=()=>{if(!buy.reportValidity()||!sell.reportValidity())return;apply.blur();send({type:"set-market-order",building:e.id,resource:control.value as ResourceId,buy:buy.value===""?undefined:Number(buy.value),sell:sell.value===""?undefined:Number(sell.value)});};
  const marketButtons:{direction:"buy"|"sell";quantity:number;button:HTMLButtonElement}[]=[];
  for(const direction of ["buy","sell"] as const)for(const quantity of [1,5] as const)marketButtons.push({direction,quantity,button:button(direction==="buy"?"ui:buy":"ui:sell",(direction==="buy"?"Kup ":"Sprzedaj ")+quantity,()=>send({type:"trade",building:e.id,resource:control.value as Resource,quantity,direction}))});
  function updateQuotes(){for(const item of marketButtons){const resource=control.value as ResourceId,quote=marketQuote(resource,item.quantity,item.direction)??0,price=item.direction==="buy"?{gold:quote}:{[resource]:item.quantity},lack=shortageMessage(price,own.stock),b=item.button;let costs=b.querySelector<HTMLElement>(".cost-strip");if(!costs){costs=document.createElement("div");b.append(costs);}renderCost(costs,price,own.stock);b.disabled=disabled||!!lack;b.title=(item.direction==="buy"?"Kup ":"Sprzedaj ")+item.quantity+" · "+STOCK_LABELS[resource]+" · "+(item.direction==="buy"?"Koszt ":"Otrzymasz ")+quote+" złota"+(lack?" · "+lack:"");let hint=b.querySelector<HTMLElement>(".session-action-reason");if(!hint){hint=document.createElement("small");hint.className="session-action-reason";b.append(hint);}hint.hidden=!b.disabled;hint.textContent=disabled?"Wstrzymano":lack?"Brak zasobów":"";b.setAttribute("aria-label",b.title);}}
  control.onchange=()=>{updateThresholds();updateQuotes();};updateQuotes();
 }
 if(["watchtower","wall-high","wall-low","towers","tower-defense","tower-square","tower-round"].includes(record.type))button("ui:release-garrison","Wyprowadź załogę",()=>send({type:"release-garrison",building:e.id}));
 if(record.type==="stables"||record.type==="dog-kennel")detail(record.type==="stables"?"Konie":"Psy",(record.specialStock??0)+"/"+(spec?.capacity??4),record.type==="stables"?"res:horse":"unit:dogs");
 if(["dog-kennel","oil-cauldron","tar-pit"].includes(record.type))button(record.type==="dog-kennel"?"ui:release-dogs":record.type==="oil-cauldron"?"ui:pour-oil":"ui:ignite-pit",record.type==="dog-kennel"?"Uwolnij psy":record.type==="oil-cauldron"?"Wylej olej":"Podpal",()=>send({type:"special",building:e.id}));
 if(record.type!=="keep")button("ui:demolish","Rozbierz",()=>{if(confirm("Rozebrać budynek?"))send({type:"demolish",building:e.id});});
 if(!buttons.length)ui.tab="details";paginate();
}
