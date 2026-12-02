import {iconMarkup} from "./action-icons";
import {MATCH_BUILDINGS,MATCH_UNITS,STOCK_LABELS,foodTotal,type MatchSnapshot} from "../engine/game-definitions";
import {wholeStock,wholeNumber,signedWhole} from "./numbers";
const escape=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const row=(a:unknown,b:unknown,icon?:string,content?:string)=>'<div class="dialog-row"><span>'+(icon?iconMarkup(icon):'')+escape(a)+'</span><b>'+(content??escape(b))+'</b></div>';
export function sessionReports(s:MatchSnapshot):string{
 const p=s.players[s.self]!,e=p.economy,r=e?.report;
 let html=row("Miesiąc",p.month,"ui:calendar")+row("Ludność",p.population+"/"+p.housing,"ui:population")+row("Zatrudnieni",p.employed,"ui:work-active")+row("Złoto",wholeStock(p.stock.gold),"res:gold")+row("Żywność",wholeStock(foodTotal(p.stock)),"res:food")+row("Popularność",wholeNumber(p.popularity),"ui:popularity");
 if(e)html+=row("Podatek",e.tax,"ui:tax")+row("Racje",e.ration,"ui:ration");
 if(r){html+="<h3>Popularność i prognoza</h3>"+row("Strach",r.fear)+row("Błogosławieństwa",wholeNumber(r.blessedShare*100)+"%")+row("Różnorodność żywności",r.foodTypes);const names={ration:"Racje",variety:"Różnorodność",tax:"Podatki",beer:"Piwo",religionPassive:"Religia",blessings:"Błogosławieństwa",fear:"Strach",total:"Łączna zmiana"};for(const [k,v] of Object.entries(r.modifiers))html+=row(names[k as keyof typeof names]??k,signedWhole(v));html+=row("Prognoza",wholeNumber(Math.max(0,Math.min(100,p.popularity+r.modifiers.total))));}
 html+="<h3>Magazyny</h3>"+(e?.storages.map(w=>row(MATCH_BUILDINGS[s.entities.find(b=>b.id===w.id)?.type??""]?.name??w.id,"","building:"+(s.entities.find(b=>b.id===w.id)?.type??"stockpile"),escape(w.usedSlots+"/"+w.capacitySlots)+" · "+Object.entries(w.inventory).filter(([,n])=>n>0).map(([id,n])=>iconMarkup("res:"+id)+escape((STOCK_LABELS[id as keyof typeof STOCK_LABELS]??id)+" "+wholeStock(n))).join(", "))).join("")??"");
 html+="<h3>Produkcja</h3>"+(e?.worksites.map(w=>row(MATCH_BUILDINGS[s.entities.find(b=>b.id===w.id)?.type??""]?.name??w.id,w.workers+"/"+w.requiredWorkers+" · "+(!w.enabled?"Wstrzymano":w.waiting||"Aktywne"),"building:"+(s.entities.find(b=>b.id===w.id)?.type??"stockpile"))).join("")??"");
 const units=new Map<string,number>();for(const u of s.entities)if(u.side===s.self&&u.kind==="unit")units.set(u.type,(units.get(u.type)??0)+1);
 html+="<h3>Armia</h3>"+[...units].map(([id,n])=>row(MATCH_UNITS[id]?.label??id,n,"unit:"+id)).join("");
 html+="<h3>Rozliczenia miesięczne</h3>"+(r?.monthlyHistory.map(m=>row("Miesiąc "+m.month,"Żywność "+wholeStock(m.foodConsumed)+" · podatki "+signedWhole(m.taxes)+" · popularność "+signedWhole(m.popularityChange))).join("")||"<p>Brak zakończonych miesięcy.</p>");return html;
}
export function sessionRanking(s:MatchSnapshot):string{return s.players.map(p=>row(p.nick+(p.side===s.self?" (Ty)":p.controller==="ai"?" (AI)":""),"Armia "+s.entities.filter(e=>e.side===p.side&&e.kind==="unit").length+" · "+(p.eliminated?"Pokonany":"Aktywny"))).join("");}
export function sessionDiplomacy(s:MatchSnapshot):string{return "<p>Każdy lord walczy samodzielnie. Sojusze nie są dostępne w tym scenariuszu.</p>"+s.players.filter(p=>p.side!==s.self).map(p=>row(p.nick,p.eliminated?"Pokonany":"Przeciwnik")).join("");}
