import type {GameEntity} from "../engine/world";
import {MATCH_BUILDINGS,MATCH_UNITS,OUTPUT_VARIANTS,STOCK_LABELS,type MatchCommand,type MatchSnapshot,type Resource} from "./rules";
import {RESOURCE_DEFINITIONS,PRODUCTION_RECIPES} from "../engine/economy-rules";
export function networkBuildingId(id:string):string{return id==="mercenary-post"?"mercenary-camp":id==="good-things"?"good":id==="bad-things"?"bad":id;}
export function supportedBuild(id:string):boolean{return id==="crenellations"||(networkBuildingId(id)!=="keep"&&networkBuildingId(id)!=="moat"&&Object.hasOwn(MATCH_BUILDINGS,networkBuildingId(id)));}

/** The original HUD uses this inspector only for commands supported by the current network core. */
export function renderNetworkInspector(panel:HTMLElement,selection:GameEntity[],snapshot:MatchSnapshot,send:(c:MatchCommand)=>void,attackMove:()=>void):void{
 panel.replaceChildren();
 const own=snapshot.players[snapshot.self]!,disabled=snapshot.paused||snapshot.phase!=="playing";
 const info=document.createElement("div");info.className="order-summary";
 const label=document.createElement("span");label.textContent=selection.length===1?selection[0]!.name:selection.length+" obiektów";
 const hp=document.createElement("meter");hp.min=0;hp.max=100;hp.value=selection.reduce((s,e)=>s+100*e.health/Math.max(1,e.maxHealth),0)/Math.max(1,selection.length);
 info.append(label,hp);panel.append(info);
 const actions=document.createElement("div");actions.className="order-grid";panel.append(actions);
 function button(icon:string,name:string,fn:()=>void,off=false,tag?:string){
  const b=document.createElement("button");b.type="button";b.title=name;b.disabled=disabled||off;
  const glyph=document.createElement("span"),text=document.createElement("small");glyph.textContent=icon;text.textContent=name;b.append(glyph,text);b.addEventListener("click",fn);
  if(tag)b.dataset.netRecruit=tag;actions.append(b);
 }
 const units=selection.filter(e=>e.team==="player"&&e.kind==="unit").slice(0,64);
 if(units.length){button("✋","Stop",()=>send({type:"stop",ids:units.map(u=>u.id)}));button("➶","Atak w ruchu",attackMove);for(const [icon,label,stance] of [["■","Utrzymaj pozycję","stand-ground"],["♜","Obronna","defensive"],["⚔","Agresywna","aggressive"]] as const)button(icon,label,()=>send({type:"stance",ids:units.map(u=>u.id),stance}));return;}
 const e=selection[0];if(selection.length!==1||!e||e.team!=="player")return;
 const record=snapshot.entities.find(r=>r.id===e.id);if(!record||record.kind!=="building")return;
 const rule=MATCH_BUILDINGS[record.type];if(!rule)return;
 if(rule.production){
  const recipe=PRODUCTION_RECIPES[rule.production],detail=document.createElement("p");detail.textContent="Pracownicy "+(record.workers??0)+"/"+recipe.workers+" · "+(record.waiting||"Produkcja")+" · "+STOCK_LABELS[record.output??recipe.output.resource];panel.prepend(detail);
 }
 if(rule.source){
  for(const [id,r] of Object.entries(MATCH_UNITS).filter(([,r])=>r.source===rule.source)){
   const req=[...r.requirements,...(id==="knights"?["horse"]:[])];
   button(r.glyph,r.label+" · "+r.goldCost,()=>send({type:"recruit",building:e.id,unit:id}),own.population-own.employed<1||own.stock.gold<r.goldCost||req.some(k=>own.stock[k as Resource]<1),id);
  }
  return;
 }
 for(const resource of OUTPUT_VARIANTS[record.type]??[])button("⚒",STOCK_LABELS[resource],()=>send({type:"output",building:e.id,resource}));
 if(record.type.startsWith("gate-")||record.type==="drawbridge")button("╫",record.gateOpen?"Zamknij":"Otwórz",()=>send({type:"gate",building:e.id}));
 if(e.health<e.maxHealth)button("＋","Napraw",()=>send({type:"repair",building:e.id}));
 if(rule.storage){
  const detail=document.createElement("p");detail.textContent=Object.entries(RESOURCE_DEFINITIONS).filter(([,r])=>r.storage===rule.storage).map(([id,r])=>r.name+" "+Math.floor(own.stock[id as Resource])).join(" · ");panel.prepend(detail);
 }
 if(record.type==="market"){
  const control=document.createElement("select");control.setAttribute("aria-label","Towar");for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS)){if(!r.buyPrice)continue;const option=document.createElement("option");option.value=id;option.textContent=r.name+" · "+r.buyPrice+"/"+r.sellPrice;control.append(option);}panel.prepend(control);
  for(const direction of ["buy","sell"] as const)for(const quantity of [1,5] as const)button(direction==="buy"?"＋":"−",(direction==="buy"?"Kup ":"Sprzedaj ")+quantity,()=>send({type:"trade",building:e.id,resource:control.value as Resource,quantity,direction}));
 }
 if(["watchtower","wall-high","wall-low","towers","tower-defense","tower-square","tower-round"].includes(record.type))button("↘","Wyprowadź załogę",()=>send({type:"special",building:e.id}));
 if(record.type==="stables"||record.type==="dog-kennel"){const detail=document.createElement("p");detail.textContent=(record.type==="stables"?"Konie: ":"Psy: ")+(record.specialStock??0)+"/4";panel.prepend(detail);}
 if(["dog-kennel","oil-cauldron","tar-pit"].includes(record.type))button("⚒",record.type==="dog-kennel"?"Uwolnij psy":record.type==="oil-cauldron"?"Wylej olej":"Podpal",()=>send({type:"special",building:e.id}));
 if(record.type!=="keep")button("×","Rozbierz",()=>{if(confirm("Rozebrać budynek?"))send({type:"demolish",building:e.id});});
}
