import { RESOURCE_DEFINITIONS, PRODUCTION_RECIPES } from "../engine/economy-rules";
import "./match.css";
import {createWorldGrid} from "../engine/grid";
import {MATCH_BUILDINGS,MATCH_UNITS,MATCH_MAP,OUTPUT_VARIANTS,STOCK_LABELS,foodTotal,type MatchCommand,type MatchSnapshot,type MatchEntity,type Resource} from "./rules";
import {LobbyRequestError,type LobbyClient,type LobbySession} from "./client";

const colors=["#9dd1ed","#e99a83"];
const terrain:Record<string,string>={sand:"#403b2b",oasis:"#4d5b31",forest:"#253c28",water:"#183849",hill:"#575344",rock:"#646058",stone:"#838178",iron:"#71584a",tar:"#302720",gravel:"#595548",scrub:"#464b35",cliff:"#55514b"};
const mapSize=MATCH_MAP.size*25;
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export async function runNetworkMatch(client:LobbyClient,session:LobbySession,onExit:()=>Promise<void>):Promise<void>{
 const root=document.querySelector<HTMLElement>("#network-match")!;
 let state=(await client.match(session)).match;
 const self=state.self;
 root.innerHTML=`
 <header class="net-top"><div class="net-brand">✠ DOMINIUM <small>PvP</small></div><div id="net-resources"></div><button id="net-exit" type="button">Opuść</button></header>
 <div class="net-strip"><span id="net-players"></span><span id="net-clock"></span><span id="net-connection" role="status">Połączono</span></div>
 <div class="net-map" id="net-map"><canvas id="net-canvas" aria-label="Mapa multiplayer"></canvas><div class="net-camera"><button id="net-home" title="Własny zamek">⌂</button><button id="net-minus" aria-label="Oddal">−</button><button id="net-plus" aria-label="Przybliż">+</button><button id="net-pan" aria-pressed="false">Przesuń</button></div><canvas id="net-minimap" width="160" height="160" aria-label="Minimapa"></canvas></div>
 <div id="net-status" role="status">Zaznacz własne jednostki i kliknij cel marszu lub ataku.</div>
 <div class="net-hud"><div class="net-tabs"><button id="net-select" class="active">⚑ Rozkazy</button><button id="net-build">♜ Budowa</button><button id="net-stock">◈ Zbrojownia</button></div><div id="net-panel" class="net-panel"></div></div>
 <div id="net-result" class="net-result" hidden><section><h2 id="net-result-title"></h2><p id="net-result-reason"></p><button id="net-result-exit">Wróć do menu</button></section></div>`;
 const get=<T extends HTMLElement>(id:string)=>root.querySelector<T>("#"+id)!;
 const canvas=get<HTMLCanvasElement>("net-canvas"),ctx=canvas.getContext("2d")!,mini=get<HTMLCanvasElement>("net-minimap"),mc=mini.getContext("2d")!;
 const panel=get("net-panel"),status=get("net-status"),conn=get("net-connection");
 const grid=createWorldGrid(MATCH_MAP.size),background=document.createElement("canvas");background.width=background.height=MATCH_MAP.size;
 const bg=background.getContext("2d")!;
 for(const t of grid.tiles){bg.fillStyle=terrain[t.terrain]??"#4c4737";bg.fillRect(t.col,t.row,1,1);}
 const positions=new Map<string,{x:number;y:number}>();
 const selected=new Set<string>();
 let closed=false,inFlight=false,commanding=false,requestEpoch=0,mode:"select"|"build"|"stock"="select",buildType:string|undefined,pan=false,buildPage=0;
 let width=1,height=1,dpr=1,scale=0.7,cx=0,cy=0,raf=0,pollTimer=0,panelKey="",pointer:{id:number;x:number;y:number;cx:number;cy:number;pan:boolean;shift:boolean;ex:number;ey:number}|undefined;
 let tradeResource:Resource="wood";
 let lastFrame=performance.now();
 const announce=(s:string)=>{status.textContent=s;};
 function home(){const k=state.entities.find(e=>e.side===self&&e.type==="keep")??state.entities.find(e=>e.side===self);cx=k?.x??mapSize/2;cy=k?.y??mapSize/2;}
 home();
 function resize(){const box=canvas.getBoundingClientRect();width=Math.max(1,box.width);height=Math.max(1,box.height);dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
 function screen(x:number,y:number){return {x:(x-cx)*scale+width/2,y:(y-cy)*scale+height/2};}
 function world(x:number,y:number){return {x:clamp((x-width/2)/scale+cx,0,mapSize-1),y:clamp((y-height/2)/scale+cy,0,mapSize-1)};}
 const getEntity=(id:string)=>state.entities.find(e=>e.id===id);
 const ownedUnits=()=>[...selected].map(getEntity).filter((e):e is MatchEntity=>!!e&&e.kind==="unit"&&e.side===self);
 function setMode(m:typeof mode){mode=m;buildType=undefined;panelKey="";for(const [id,value] of [["net-select","select"],["net-build","build"],["net-stock","stock"]])get(id!).classList.toggle("active",m===value);renderPanel();}
 function button(label:string,action:()=>void,disabled=false,title=""){const b=document.createElement("button");b.type="button";b.textContent=label;b.title=title;b.disabled=disabled;b.addEventListener("click",action);return b;}
 function info(s:string){const p=document.createElement("p");p.textContent=s;panel.append(p);}
 function accept(next:MatchSnapshot){if(next.tick<state.tick&&next.phase!=="finished")return;state=next;for(const id of selected)if(!getEntity(id))selected.delete(id);for(const id of positions.keys())if(!getEntity(id))positions.delete(id);updateHud();}
 async function send(command:MatchCommand){
  if(closed||commanding||state.phase!=="playing")return;
  commanding=true;requestEpoch++;
  try{const response=await client.command(session,command);accept(response.match);announce(command.type==="build"?"Wzniesiono budynek.":command.type==="recruit"?"Zrekrutowano jednostkę.":"Rozkaz przyjęty.");if(command.type==="build"){buildType=undefined;panelKey="";renderPanel();}}
  catch(e){announce(e instanceof Error?e.message:"Błąd rozkazu.");}
  finally{commanding=false;}
 }
 function renderPanel(){
  const p=state.players[self]!,entities=[...selected].map(getEntity).filter((e):e is MatchEntity=>!!e);
  // Only rebuild when meaningful UI changes; avoid replacing a button during a click.
  const key=JSON.stringify([mode,buildType,buildPage,entities.map(e=>[e.id,e.type,e.output]),Object.values(p.stock).map(Math.floor),p.population,p.employed,state.phase,state.paused,entities.map(e=>[e.gateOpen,e.waiting,Math.floor(e.hp)])]);
  if(key===panelKey)return;panelKey=key;panel.replaceChildren();
  const disabled=state.phase!=="playing"||state.paused;
  if(mode==="stock"){
   info("Wyposażenie i zasoby własnego zamku");
   const row=document.createElement("div");row.className="net-items";
   for(const [k,v] of Object.entries(p.stock)){const e=document.createElement("span");e.className="net-stock-item";e.textContent=STOCK_LABELS[k as Resource]+": "+Math.floor(v);row.append(e);}panel.append(row);return;
  }
  if(mode==="build"){
   const buildings=Object.entries(MATCH_BUILDINGS).filter(([id])=>id!=="keep"),perPage=6,maxPage=Math.ceil(buildings.length/perPage)-1;
   info(buildType?"Wybierz wolne pole w promieniu 26 pól od zamku.":"Wybierz budynek");
   const row=document.createElement("div");row.className="net-items";
   for(const [id,b] of buildings.slice(buildPage*perPage,(buildPage+1)*perPage)){
    const cost=[b.wood&&b.wood+" drewna",b.stone&&b.stone+" kamienia",b.gold&&b.gold+" złota"].filter(Boolean).join(" · ");
    const item=button(b.glyph+" "+b.name,()=>{buildType=id;panelKey="";renderPanel();announce("Budowa: "+b.name);},disabled||p.stock.wood<b.wood||p.stock.stone<b.stone||p.stock.gold<b.gold,cost);
    item.dataset.netBuild=id;item.classList.toggle("active",id===buildType);const small=document.createElement("small");small.textContent=cost;item.append(small);row.append(item);
   }panel.append(row);
   const nav=document.createElement("div");nav.className="net-pager";nav.append(button("‹",()=>{buildPage--;renderPanel();},buildPage===0),document.createTextNode((buildPage+1)+"/"+(maxPage+1)),button("›",()=>{buildPage++;renderPanel();},buildPage===maxPage));panel.append(nav);return;
  }
  if(entities.length===1&&entities[0]!.kind==="building"){
   const e=entities[0]!,rule=MATCH_BUILDINGS[e.type]!;
   info(rule.name+(e.side===self?" · własny":" · przeciwnik"));
   if(e.side!==self)return;
   const row=document.createElement("div");row.className="net-items";
   if(rule.source)for(const [id,u] of Object.entries(MATCH_UNITS).filter(([,u])=>u.source===rule.source)){
    const req=[...u.requirements,...(id==="knights"?["horse"]:[])];
    const b=button(u.glyph+" "+u.label,()=>void send({type:"recruit",unit:id,building:e.id}),disabled||p.population-p.employed<1||p.stock.gold<u.goldCost||req.some(k=>p.stock[k as Resource]<1),u.goldCost+" złota · "+req.map(k=>STOCK_LABELS[k as Resource]).join(", "));
    b.dataset.netRecruit=id;const small=document.createElement("small");small.textContent=u.goldCost+" zł";b.append(small);row.append(b);
   }
   for(const output of OUTPUT_VARIANTS[e.type]??[]){const b=button("Produkuj "+STOCK_LABELS[output],()=>void send({type:"output",building:e.id,resource:output}),disabled);b.classList.toggle("active",e.output===output);row.append(b);}
   if(e.type.startsWith("gate-"))row.append(button(e.gateOpen?"Zamknij bramę":"Otwórz bramę",()=>void send({type:"gate",building:e.id}),disabled));
   if(e.hp<e.maxHp)row.append(button("Napraw",()=>void send({type:"repair",building:e.id}),disabled));
   if(rule.production){const r=PRODUCTION_RECIPES[rule.production];info("Pracownicy: "+(e.workers??0)+"/"+r.workers+" · "+(e.waiting||"Produkcja")+" · "+STOCK_LABELS[e.output??r.output.resource]);}
   if(e.type==="market"){const control=document.createElement("select");control.setAttribute("aria-label","Towar");for(const [id,r] of Object.entries(RESOURCE_DEFINITIONS)){if(!r.buyPrice)continue;const option=document.createElement("option");option.value=id;option.textContent=r.name+" · kup "+r.buyPrice+" / sprzedaj "+r.sellPrice;control.append(option);}control.value=tradeResource;control.addEventListener("change",()=>{tradeResource=control.value as Resource;});row.append(control);for(const direction of ["buy","sell"] as const)for(const quantity of [1,5] as const)row.append(button((direction==="buy"?"Kup ":"Sprzedaj ")+quantity,()=>void send({type:"trade",building:e.id,resource:tradeResource,quantity,direction}),disabled));}
   if(e.type!=="keep")row.append(button("Rozbierz",()=>{if(confirm("Rozebrać budynek?"))void send({type:"demolish",building:e.id});},disabled));
   panel.append(row);return;
  }
  if(ownedUnits().length){info("Zaznaczone jednostki: "+ownedUnits().length+" · kliknij teren lub przeciwnika");panel.append(button("■ Zatrzymaj",()=>void send({type:"stop",ids:ownedUnits().slice(0,64).map(e=>e.id)}),disabled));}
  else info("Wybierz wojsko lub budynek. Przeciągnij, aby zaznaczyć grupę. Niebiescy i czerwoni to dwie strony konfliktu.");
 }
 function updateHud(){
  const p=state.players[self]!,opponent=state.players[1-self]!;
  get("net-resources").textContent="◈ "+Math.floor(p.stock.gold)+"  ❧ "+Math.floor(foodTotal(p.stock))+"  ♧ "+Math.floor(p.stock.wood)+"  ◩ "+Math.floor(p.stock.stone)+"  ♟ "+(p.population-p.employed)+"/"+p.population+" / "+p.housing;
  get("net-players").textContent=p.nick+" (Ty)  ×  "+opponent.nick;get("net-players").style.color=colors[self]!;
  get("net-clock").textContent=Math.floor(state.elapsed/60)+":"+String(Math.floor(state.elapsed%60)).padStart(2,"0");
  conn.textContent=state.paused?"Oczekiwanie na przeciwnika…":"Połączono";
  if(state.phase==="finished"){
   get("net-result").hidden=false;get("net-result-title").textContent=state.winner==="draw"?"Remis":state.winner===self?"Zwycięstwo":"Porażka";
   get("net-result-reason").textContent=state.reason;
  }renderPanel();
 }
 function draw(now:number){
  if(closed)return;
  const dt=Math.min(0.1,(now-lastFrame)/1000);lastFrame=now;
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle="#10120e";ctx.fillRect(0,0,width,height);
  const a=screen(0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(background,a.x,a.y,mapSize*scale,mapSize*scale);
  if(scale>=0.45){
   ctx.font=Math.max(8,18*scale)+"px monospace";ctx.textAlign="center";ctx.textBaseline="middle";
   const x0=Math.max(0,Math.floor((cx-width/2/scale)/25)),x1=Math.min(grid.columns-1,Math.ceil((cx+width/2/scale)/25));
   const y0=Math.max(0,Math.floor((cy-height/2/scale)/25)),y1=Math.min(grid.rows-1,Math.ceil((cy+height/2/scale)/25));
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const t=grid.tiles[y*grid.columns+x]!,p=screen((x+.5)*25,(y+.5)*25);const symbol=t.terrain==="forest"?"T":t.terrain==="water"?"~":t.terrain==="rock"||t.terrain==="stone"?"▲":(x+y*17)%7===0?"·":"";if(symbol){ctx.fillStyle=t.terrain==="forest"?"#74955b":t.terrain==="water"?"#49899d":"#88816b";ctx.fillText(symbol,p.x,p.y);}}
  }
  for(const e of state.entities){
   let pos=positions.get(e.id);if(!pos){pos={x:e.x,y:e.y};positions.set(e.id,pos);}
   const factor=Math.min(1,dt*12);pos.x+=(e.x-pos.x)*factor;pos.y+=(e.y-pos.y)*factor;
   const p=screen(pos.x,pos.y),size=Math.max(e.kind==="building"?10:7,e.size*25*scale);
   if(p.x<-size||p.x>width+size||p.y<-size||p.y>height+size)continue;
   const c=colors[e.side]!,glyph=e.kind==="building"?MATCH_BUILDINGS[e.type]?.glyph:e.type==="lord"?"✠":MATCH_UNITS[e.type]?.glyph;
   if(e.kind==="building"){ctx.fillStyle=e.gateOpen?"#14171044":"#141710e8";ctx.fillRect(p.x-size/2,p.y-size/2,size,size);ctx.strokeStyle=c;ctx.lineWidth=1;ctx.strokeRect(p.x-size/2,p.y-size/2,size,size);
    ctx.font=Math.max(10,Math.min(size*.32,18))+"px monospace";ctx.fillStyle=c;ctx.textAlign="center";ctx.textBaseline="middle";
    if(size>=24){for(let row=1;row<=2;row++)for(let col=1;col<=2;col++)ctx.fillText(glyph??"▣",p.x+(col-1.5)*size*.38,p.y+(row-1.5)*size*.38);}else ctx.fillText(glyph??"▣",p.x,p.y);
   }else{ctx.font="bold "+Math.max(11,Math.min(25,20*scale))+"px monospace";ctx.fillStyle=c;ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(glyph??"†",p.x,p.y);}
   if(selected.has(e.id)){ctx.strokeStyle="#f5e1a4";ctx.lineWidth=1.5;ctx.strokeRect(p.x-size/2-3,p.y-size/2-3,size+6,size+6);}
   if(e.hp<e.maxHp||selected.has(e.id)){ctx.fillStyle="#171912";ctx.fillRect(p.x-size/2,p.y-size/2-5,size,3);ctx.fillStyle=c;ctx.fillRect(p.x-size/2,p.y-size/2-5,size*e.hp/e.maxHp,3);}
  }
  if(pointer&&!pointer.pan&&Math.hypot(pointer.ex-pointer.x,pointer.ey-pointer.y)>6){ctx.strokeStyle="#e9ce8d";ctx.fillStyle="#e9ce8d22";ctx.fillRect(pointer.x,pointer.y,pointer.ex-pointer.x,pointer.ey-pointer.y);ctx.strokeRect(pointer.x,pointer.y,pointer.ex-pointer.x,pointer.ey-pointer.y);}
  mc.imageSmoothingEnabled=false;mc.drawImage(background,0,0,160,160);
  for(const e of state.entities){mc.fillStyle=colors[e.side]!;mc.fillRect(e.x/mapSize*160,e.y/mapSize*160,e.kind==="building"?3:1.5,e.kind==="building"?3:1.5);}
  mc.strokeStyle="#f5e1a4";mc.strokeRect((cx-width/2/scale)/mapSize*160,(cy-height/2/scale)/mapSize*160,width/scale/mapSize*160,height/scale/mapSize*160);
  raf=requestAnimationFrame(draw);
 }
 const coords=(e:PointerEvent)=>{const rect=canvas.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};};
 function pick(x:number,y:number){return [...state.entities].sort((a,b)=>Number(a.kind==="building")-Number(b.kind==="building")).find(e=>{const p=screen(e.x,e.y),r=e.kind==="building"?e.size*25*scale/2:Math.max(9,12*scale);return Math.abs(p.x-x)<=r&&Math.abs(p.y-y)<=r;});}
 canvas.addEventListener("pointerdown",e=>{if(e.button!==0&&e.button!==1&&e.button!==2)return;const p=coords(e);pointer={id:e.pointerId,x:p.x,y:p.y,ex:p.x,ey:p.y,cx,cy,pan:pan||e.button!==0,shift:e.shiftKey};canvas.setPointerCapture(e.pointerId);});
 canvas.addEventListener("pointermove",e=>{if(!pointer||pointer.id!==e.pointerId)return;const p=coords(e);pointer.ex=p.x;pointer.ey=p.y;if(pointer.pan){cx=clamp(pointer.cx-(p.x-pointer.x)/scale,0,mapSize);cy=clamp(pointer.cy-(p.y-pointer.y)/scale,0,mapSize);}});
 canvas.addEventListener("pointercancel",()=>{pointer=undefined;});
 canvas.addEventListener("pointerup",e=>{
  if(!pointer||pointer.id!==e.pointerId)return;const start=pointer,p=coords(e);pointer=undefined;
  if(start.pan)return;
  if(Math.hypot(p.x-start.x,p.y-start.y)>6){if(!start.shift)selected.clear();for(const u of state.entities)if(u.side===self&&u.kind==="unit"){const q=screen(u.x,u.y);if(selected.size<64&&q.x>=Math.min(start.x,p.x)&&q.x<=Math.max(start.x,p.x)&&q.y>=Math.min(start.y,p.y)&&q.y<=Math.max(start.y,p.y))selected.add(u.id);}setMode("select");return;}
  const at=world(p.x,p.y),entity=pick(p.x,p.y),units=ownedUnits();
  if(mode==="build"&&buildType){void send({type:"build",building:buildType,...at});return;}
  if(units.length&&entity?.side!==self){if(entity)void send({type:"attack",ids:units.slice(0,64).map(u=>u.id),target:entity.id});else void send({type:"move",ids:units.slice(0,64).map(u=>u.id),...at});return;}
  if(!start.shift)selected.clear();if(entity){if(start.shift&&selected.has(entity.id))selected.delete(entity.id);else selected.add(entity.id);}setMode("select");
 });
 canvas.addEventListener("contextmenu",e=>e.preventDefault());
 canvas.addEventListener("wheel",e=>{e.preventDefault();scale=clamp(scale*(e.deltaY<0?1.15:1/1.15),0.12,2.2);},{passive:false});
 mini.addEventListener("click",e=>{const r=mini.getBoundingClientRect();cx=clamp((e.clientX-r.left)/r.width*mapSize,0,mapSize);cy=clamp((e.clientY-r.top)/r.height*mapSize,0,mapSize);});
 get("net-home").addEventListener("click",home);get("net-minus").addEventListener("click",()=>scale=clamp(scale/1.25,0.12,2.2));get("net-plus").addEventListener("click",()=>scale=clamp(scale*1.25,0.12,2.2));
 get("net-pan").addEventListener("click",()=>{pan=!pan;get("net-pan").setAttribute("aria-pressed",String(pan));});
 get("net-select").addEventListener("click",()=>setMode("select"));get("net-build").addEventListener("click",()=>setMode("build"));get("net-stock").addEventListener("click",()=>setMode("stock"));
 const keydown=(e:KeyboardEvent)=>{if(e.key==="Escape"){selected.clear();setMode("select");}else if(e.key==="ArrowLeft")cx=clamp(cx-100/scale,0,mapSize);else if(e.key==="ArrowRight")cx=clamp(cx+100/scale,0,mapSize);else if(e.key==="ArrowUp")cy=clamp(cy-100/scale,0,mapSize);else if(e.key==="ArrowDown")cy=clamp(cy+100/scale,0,mapSize);};
 const observer=new ResizeObserver(resize);
 async function exit(){if(closed)return;closed=true;clearInterval(pollTimer);cancelAnimationFrame(raf);observer.disconnect();window.removeEventListener("keydown",keydown);root.hidden=true;await onExit();}
 get("net-exit").addEventListener("click",()=>{if(state.phase==="finished"||confirm("Opuścić mecz? Oznacza to poddanie."))void exit();});get("net-result-exit").addEventListener("click",()=>void exit());
 async function poll(){
  if(closed||inFlight||commanding)return;inFlight=true;const epoch=requestEpoch;
  try{const r=await client.match(session);if(!closed&&epoch===requestEpoch&&!commanding)accept(r.match);}
  catch(e){if(closed)return;conn.textContent="Utracono połączenie — ponawianie";if(e instanceof LobbyRequestError&&(e.status===401||e.status===404)){clearInterval(pollTimer);get("net-result").hidden=false;get("net-result-title").textContent="Sesja wygasła";get("net-result-reason").textContent=e.message;}}
  finally{inFlight=false;}
 }
 document.querySelector<HTMLElement>("#start-menu")!.hidden=true;root.hidden=false;resize();observer.observe(canvas);window.addEventListener("keydown",keydown);
 updateHud();raf=requestAnimationFrame(draw);pollTimer=window.setInterval(()=>void poll(),300);
}
