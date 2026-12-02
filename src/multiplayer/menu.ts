import {createActionIcon} from "../ui/action-icons";
import { LobbyClient, LobbyRequestError, normalizeCode, type LobbySession, type RoomSummary } from "./client";
import {SCENARIO_CATALOG,type ScenarioId,type ScenarioConfig} from "../maps/session-scenarios";
import { generateNickname, loadNickname, saveNickname, validNickname } from "./profile";

export function installMultiplayerMenu() {
  const get=<T extends HTMLElement>(id:string)=>document.querySelector<T>("#"+id)!;
  const home=get("start-home"), panel=get("start-multiplayer"), entry=get("mp-entry"), lobby=get("mp-lobby");
  const open=get<HTMLButtonElement>("multiplayer-button"), back=get<HTMLButtonElement>("mp-back");
  const nickname=get<HTMLInputElement>("mp-nick"), roomName=get<HTMLInputElement>("mp-name"), code=get<HTMLInputElement>("mp-code");
  const create=get<HTMLFormElement>("mp-create"), join=get<HTMLFormElement>("mp-join");
  const notice=get("mp-status"), members=get("mp-members"), title=get("mp-room-name"), roomCode=get("mp-room-code"), count=get("mp-count");
  const ready=get<HTMLButtonElement>("mp-ready"), copy=get<HTMLButtonElement>("mp-copy"), leave=get<HTMLButtonElement>("mp-leave");
  const client=new LobbyClient();let session:LobbySession|undefined, busy=false, timer:number|undefined, epoch=0;
  let polling=false,listPolling=false,listEpoch=0,roomPage=0,launching=false;
  const startMatch=get<HTMLButtonElement>("mp-start-match"),startHint=get("mp-start-hint");
  let publicRooms:RoomSummary[]=[];
  const roomList=get("mp-rooms"), listStatus=get("mp-list-status"), total=get("mp-room-total"), pages=get("mp-pages");
  const prev=get<HTMLButtonElement>("mp-prev"), next=get<HTMLButtonElement>("mp-next"), refreshButton=get<HTMLButtonElement>("mp-refresh");
  const privateRoom=get<HTMLInputElement>("mp-private"),map=get<HTMLSelectElement>("mp-map"),size=get<HTMLSelectElement>("mp-size"),ai=get<HTMLSelectElement>("mp-ai");
  map.onchange=()=>{size.disabled=map.value==="imported-map-one";if(size.disabled)size.value="200";ai.disabled=map.value!=="frontier-balanced";if(ai.disabled)ai.value="0";};
  let storage:Storage|undefined;
  try{storage=window.localStorage;}catch{/* Browser storage unavailable. */}
  nickname.value=loadNickname(storage);
  nickname.addEventListener("input",()=>{saveNickname(storage,nickname.value);});
  nickname.addEventListener("change",()=>{if(validNickname(nickname.value))nickname.value=nickname.value.trim().replace(/\s+/gu," ");});
  get("mp-random-nick").addEventListener("click",()=>{nickname.value=generateNickname();saveNickname(storage,nickname.value);nickname.focus();});
  function renderRooms(){
    const pageSize=3,maxPage=Math.max(0,Math.ceil(publicRooms.length/pageSize)-1);
    roomPage=Math.min(maxPage,roomPage);
    total.textContent="("+publicRooms.length+")";
    pages.hidden=maxPage===0;prev.disabled=roomPage===0;next.disabled=roomPage>=maxPage;
    get("mp-page-number").textContent=(roomPage+1)+" / "+(maxPage+1);
    const activeCode=(document.activeElement as HTMLElement|null)?.dataset.roomCode;
    roomList.replaceChildren();
    if(!publicRooms.length){const empty=document.createElement("li");empty.className="mp-empty";empty.textContent="Brak publicznych pokoi. Utwórz pierwszy!";roomList.append(empty);return;}
    for(const r of publicRooms.slice(roomPage*pageSize,(roomPage+1)*pageSize)){
      const row=document.createElement("li");row.className="mp-room-row";
      const names=document.createElement("span"), name=document.createElement("strong"), host=document.createElement("small");
      name.textContent=r.name;host.replaceChildren(createActionIcon("unit:lord"),document.createTextNode(" "+r.host));names.append(name,host);
      const occupancy=document.createElement("span");occupancy.className="mp-occupancy";occupancy.textContent=r.players+"/"+r.capacity;
      const button=document.createElement("button");button.type="button";button.className="mp-secondary";button.dataset.roomCode=r.code;
      button.textContent=r.players>=r.capacity?"Pełny":"Dołącz";button.disabled=busy||r.players>=r.capacity;
      button.setAttribute("aria-label",button.textContent+" — "+r.name);
      button.addEventListener("click",()=>void connect("join",r.code));row.append(names,occupancy,button);roomList.append(row);
      if(activeCode===r.code&&!button.disabled)button.focus({preventScroll:true});
    }
  }
  async function refreshList(){
    if(panel.hidden||session||busy||listPolling)return;
    const version=listEpoch;listPolling=true;refreshButton.disabled=true;
    try{const data=await client.list();if(version!==listEpoch||panel.hidden||session)return;publicRooms=data.rooms;renderRooms();listStatus.textContent="Lista aktualna · automatyczne odświeżanie";}
    catch(error){if(version!==listEpoch||panel.hidden||session)return;listStatus.textContent="Nie udało się odświeżyć listy.";publicRooms=[];renderRooms();}
    finally{listPolling=false;refreshButton.disabled=false;}
  }
  prev.addEventListener("click",()=>{roomPage=Math.max(0,roomPage-1);renderRooms();});
  next.addEventListener("click",()=>{roomPage++;renderRooms();});
  refreshButton.addEventListener("click",()=>void refreshList());
  function startList(){stop();listEpoch++;roomPage=0;publicRooms=[];renderRooms();listStatus.textContent="Ładowanie listy…";void refreshList();timer=window.setInterval(()=>void refreshList(),2500);}

  const tell=(text:string,error=false)=>{notice.textContent=text;notice.dataset.error=String(error);};
  const setBusy=(value:boolean)=>{busy=value;for(const b of panel.querySelectorAll<HTMLButtonElement>("form button, #mp-ready, #mp-leave"))b.disabled=value;renderRooms();};
  const stop=()=>{if(timer!==undefined)window.clearInterval(timer);timer=undefined;};
  function show(){
    home.hidden=true;panel.hidden=false;entry.hidden=false;lobby.hidden=true;back.hidden=false;
    tell("");startList();nickname.focus();
  }
  function returnHome(){if(busy||session)return;stop();listEpoch++;panel.hidden=true;home.hidden=false;open.focus();}
  function render(){
    if(!session)return;const r=session.room;
    if(r.phase!=="lobby"){void launchMatch();return;}
    entry.hidden=true;lobby.hidden=false;back.hidden=true;
    title.textContent=r.name+" · "+(SCENARIO_CATALOG.find(s=>s.id===r.scenario.id)?.name??r.scenario.id)+" "+r.scenario.size+"×"+r.scenario.size+(r.aiCount?" · AI: "+r.aiCount:"");get("mp-room-visibility").textContent=r.visibility==="private"?"PRYWATNY POKÓJ":"PUBLICZNY POKÓJ";roomCode.textContent=r.code;count.textContent=r.players.length+" / "+r.capacity;
    members.replaceChildren();
    for(let i=0;i<r.capacity;i++){
      const p=r.players[i],row=document.createElement("li");row.className="mp-member"+(p?"":" vacant");
      const icon=document.createElement("span");icon.className="mp-avatar";icon.append(createActionIcon(p?(p.id===r.hostId?"unit:lord":"ui:flag"):"cmd:plus"));
      const label=document.createElement("span");label.className="mp-member-name";
      const name=document.createElement("strong");name.textContent=p?p.nick:"Wolne miejsce";
      const meta=document.createElement("small");meta.textContent=p?(p.id===r.hostId?"Gospodarz":"Gracz")+(p.id===r.selfId?" · Ty":""):"Oczekiwanie na gracza";
      label.append(name,meta);
      const state=document.createElement("span");state.className="mp-ready-state";state.dataset.ready=String(!!p?.ready);
      state.textContent=p?(p.ready?"Gotowy":"Nie gotowy"):"—";
      row.append(icon,label,state);members.append(row);
    }
    const self=r.players.find(p=>p.id===r.selfId);
    ready.textContent=self?.ready?"Cofnij gotowość":"Jestem gotowy";
    ready.setAttribute("aria-pressed",String(!!self?.ready));
    const host=r.selfId===r.hostId,allReady=r.players.length===r.capacity&&r.players.every(p=>p.ready);
    startMatch.hidden=!host;startMatch.disabled=busy||!allReady;
    get("mp-scenario-summary").textContent=(SCENARIO_CATALOG.find(s=>s.id===r.scenario.id)?.name??r.scenario.id)+" · "+r.scenario.size+" × "+r.scenario.size+" · 2 graczy + "+r.aiCount+" AI";
    startHint.textContent=allReady?(host?"Wszyscy gotowi. Możesz rozpocząć mecz.":"Wszyscy gotowi. Czekaj na gospodarza."):"Obaj gracze muszą być gotowi.";
  }
  async function launchMatch(){
    if(!session||launching)return;launching=true;stop();const current=session;
    tell("Ładowanie meczu…");
    try{const {launchSharedGame}=await import("./shared-runtime");await launchSharedGame(client,current);}catch(e){launching=false;session=undefined;try{await client.leave(current);}catch{}show();tell(e instanceof Error?e.message:"Nie udało się uruchomić meczu.",true);}
  }
  startMatch.addEventListener("click",async()=>{
    if(!session||busy)return;const current=session;epoch++;setBusy(true);startMatch.disabled=true;
    try{const data=await client.start(current);if(session===current){session={...current,room:data.room};render();}}catch(e){tell(e instanceof Error?e.message:"Nie udało się uruchomić meczu.",true);}
    finally{setBusy(false);if(session?.room.phase==="lobby")render();}
  });
  async function refresh(){
    if(!session||busy||polling||launching)return;const current=session,version=epoch;polling=true;
    try{
      const data=await client.state(current);
      if(session!==current||version!==epoch)return;
      session={...current,room:data.room};render();tell("Połączono z pokojem.");
    }catch(error){
      if(version!==epoch||session!==current)return;
      if(error instanceof LobbyRequestError&&(error.status===401||error.status===404)){session=undefined;stop();entry.hidden=false;lobby.hidden=true;back.hidden=false;startList();}
      tell(error instanceof Error?error.message:"Utracono połączenie.",true);
    }finally{polling=false;}
  }
  async function connect(action:"create"|"join",directCode?:string){
    if(busy||session)return;
    const nick=nickname.value.trim();
    if(!validNickname(nick)){tell("Podaj nick (2–24 znaki).",true);nickname.focus();return;}
    if(action==="create"&&roomName.value.trim().length<2){tell("Podaj nazwę pokoju.",true);roomName.focus();return;}
    if(action==="join"&&normalizeCode(directCode??code.value).length!==6){tell("Wpisz sześcioznakowy kod pokoju.",true);code.focus();return;}
    saveNickname(storage,nick);setBusy(true);tell("Łączenie…");
    try{session=await(action==="create"?client.create(nick,roomName.value,privateRoom.checked?"private":"public",{id:map.value as ScenarioId,size:Number(size.value)},Number(ai.value)):client.join(nick,directCode??code.value));epoch++;listEpoch++;render();tell("Połączono z pokojem.");stop();timer=window.setInterval(()=>void refresh(),2500);roomCode.focus();}
    catch(error){tell(error instanceof Error?error.message:"Nie udało się połączyć.",true);}
    finally{setBusy(false);if(!session)void refreshList();else if(session.room.phase==="lobby")render();}
  }
  open.addEventListener("click",show);back.addEventListener("click",returnHome);
  code.addEventListener("input",()=>{code.value=normalizeCode(code.value);});
  create.addEventListener("submit",e=>{e.preventDefault();void connect("create");});
  join.addEventListener("submit",e=>{e.preventDefault();void connect("join");});
  ready.addEventListener("click",async()=>{
    if(!session||busy)return;const current=session;epoch++;setBusy(true);
    try{const data=await client.ready(current,!current.room.players.find(p=>p.id===current.room.selfId)?.ready);if(session===current){session={...current,room:data.room};render();tell("Zmieniono gotowość.");}}
    catch(e){tell(e instanceof Error?e.message:"Błąd połączenia.",true);}finally{setBusy(false);if(session?.room.phase==="lobby")render();}
  });
  copy.addEventListener("click",async()=>{
    if(!session)return;const value=session.room.code;
    try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(value);else{const input=document.createElement("textarea");input.value=value;input.style.position="fixed";input.style.opacity="0";panel.append(input);input.select();const ok=document.execCommand("copy");input.remove();if(!ok)throw Error();}tell("Skopiowano kod pokoju: "+value);}
    catch{tell("Kod pokoju: "+value+". Możesz go zaznaczyć i skopiować ręcznie.");}
  });
  leave.addEventListener("click",async()=>{
    if(!session||busy)return;const current=session;epoch++;setBusy(true);stop();
    try{await client.leave(current);}catch{/* Server expires abandoned sessions. */}
    finally{session=undefined;setBusy(false);entry.hidden=false;lobby.hidden=true;back.hidden=false;tell("Opuszczono pokój.");startList();nickname.focus();}
  });
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!panel.hidden&&!session&&!busy)returnHome();});
  window.addEventListener("pagehide",()=>{if(session&&!launching)void client.leave(session).catch(()=>{});});
  const invited=normalizeCode(new URLSearchParams(location.search).get("room")??"");
  if(invited.length===6){code.value=invited;show();}
  return {openWithScenario(scenario:ScenarioConfig){
   map.value=scenario.id;size.value=String(scenario.size);ai.value=String((scenario.participants??2)-2);
   map.onchange?.call(map,new Event("change"));show();roomName.focus();
  }};
}
