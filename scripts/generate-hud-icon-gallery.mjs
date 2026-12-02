import {writeFileSync} from "node:fs";
import {ICON_REGISTRY} from "../src/ui/action-icons.ts";
import {MATCH_BUILDINGS,MATCH_UNITS,STOCK_LABELS} from "../src/engine/game-definitions.ts";
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const groups=[["building:","Budynki"],["unit:","Jednostki i machiny"],["res:","Zasoby"],["ui:","Stany, akcje i nawigacja"],["cmd:","Kategorie i podstawowe rozkazy"]];
let y=80;const rows=[];
for(const [prefix,title] of groups){
 rows.push('<text x="24" y="'+y+'" font-size="19" font-weight="bold">'+title+'</text>');y+=16;
 const entries=Object.entries(ICON_REGISTRY).filter(([id])=>id.startsWith(prefix));
 for(const [i,[id,path]] of entries.entries()){
 const key=id.slice(prefix.length),name=prefix==="building:"?MATCH_BUILDINGS[key]?.name??key:prefix==="unit:"?MATCH_UNITS[key]?.label??key:prefix==="res:"?STOCK_LABELS[key]??key:key;
 const x=24+(i%7)*150,top=y+Math.floor(i/7)*104;
 rows.push('<g transform="translate('+x+' '+top+')"><rect width="142" height="96" rx="3" fill="#22271f" stroke="#625841"/><svg x="51" y="5" width="40" height="40" viewBox="0 0 24 24"><path d="'+esc(path)+'" fill="none" stroke="#f0d496" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg><text x="71" y="62" text-anchor="middle" font-size="10">'+esc(name.length>24?name.slice(0,23)+"…":name)+'</text><text x="71" y="79" text-anchor="middle" font-size="9" fill="#b9ac8b">'+esc(key)+'</text><title>'+esc(name+" — "+id)+'</title></g>');
 }
 y+=Math.ceil(entries.length/7)*104+28;
}
writeFileSync(new URL("../docs/HUD-ICON-GALLERY.svg",import.meta.url),'<svg xmlns="http://www.w3.org/2000/svg" width="1090" height="'+y+'" viewBox="0 0 1090 '+y+'"><title>DOMINIUM — rejestr ikon HUD</title><rect width="100%" height="100%" fill="#141711"/><g fill="#f0d496" font-family="monospace"><text x="24" y="32" font-size="23" font-weight="bold">DOMINIUM / IKONY SVG</text><text x="24" y="52" font-size="12">'+Object.keys(ICON_REGISTRY).length+' odrębnych piktogramów · 24×24 · galeria generowana z kodu gry</text>'+rows.join("")+'</g></svg>\n');
