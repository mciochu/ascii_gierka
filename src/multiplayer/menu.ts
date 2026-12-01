import { LobbyClient, LobbyRequestError, normalizeCode, type LobbySession } from "./client";

export function installMultiplayerMenu():void {
  const get=<T extends HTMLElement>(id:string)=>document.querySelector<T>("#"+id)!;
  const home=get("start-home"), panel=get("start-multiplayer"), entry=get("mp-entry"), lobby=get("mp-lobby");
  const open=get<HTMLButtonElement>("multiplayer-button"), back=get<HTMLButtonElement>("mp-back");
  const nickname=get<HTMLInputElement>("mp-nick"), roomName=get<HTMLInputElement>("mp-name"), code=get<HTMLInputElement>("mp-code");
  const create=get<HTMLFormElement>("mp-create"), join=get<HTMLFormElement>("mp-join");
  const notice=get("mp-status"), members=get("mp-members"), title=get("mp-room-name"), roomCode=get("mp-room-code"), count=get("mp-count");
  const ready=get<HTMLButtonElement>("mp-ready"), copy=get<HTMLButtonElement>("mp-copy"), leave=get<HTMLButtonElement>("mp-leave");
  const client=new LobbyClient();let session:LobbySession|undefined, busy=false, timer:number|undefined, epoch=0;
  let polling=false;
  const tell=(text:string,error=false)=>{notice.textContent=text;notice.dataset.error=String(error);};
  const setBusy=(value:boolean)=>{busy=value;for(const b of panel.querySelectorAll<HTMLButtonElement>("form button, #mp-ready, #mp-leave"))b.disabled=value;};
  const stop=()=>{if(timer!==undefined)window.clearInterval(timer);timer=undefined;};
  function show(){
    home.hidden=true;panel.hidden=false;entry.hidden=false;lobby.hidden=true;back.hidden=false;
    tell("");nickname.focus();
  }
  function returnHome(){if(busy||session)return;stop();panel.hidden=true;home.hidden=false;open.focus();}
  function render(){
    if(!session)return;const r=session.room;
    entry.hidden=true;lobby.hidden=false;back.hidden=true;
    title.textContent=r.name;roomCode.textContent=r.code;count.textContent=r.players.length+" / "+r.capacity;
    members.replaceChildren();
    for(let i=0;i<r.capacity;i++){
      const p=r.players[i],row=document.createElement("li");row.className="mp-member"+(p?"":" vacant");
      const icon=document.createElement("span");icon.className="mp-avatar";icon.textContent=p?(p.id===r.hostId?"♜":"⚑"):"＋";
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
  }
  async function refresh(){
    if(!session||busy||polling)return;const current=session,version=epoch;polling=true;
    try{
      const data=await client.state(current);
      if(session!==current||version!==epoch)return;
      session={...current,room:data.room};render();tell("Połączono z pokojem.");
    }catch(error){
      if(version!==epoch||session!==current)return;
      if(error instanceof LobbyRequestError&&(error.status===401||error.status===404)){session=undefined;stop();entry.hidden=false;lobby.hidden=true;back.hidden=false;}
      tell(error instanceof Error?error.message:"Utracono połączenie.",true);
    }finally{polling=false;}
  }
  async function connect(action:"create"|"join"){
    if(busy||session)return;
    const nick=nickname.value.trim();
    if(nick.length<2){tell("Podaj nick (2–24 znaki).",true);nickname.focus();return;}
    if(action==="create"&&roomName.value.trim().length<2){tell("Podaj nazwę pokoju.",true);roomName.focus();return;}
    if(action==="join"&&normalizeCode(code.value).length!==6){tell("Wpisz sześci znakowy kod pokoju.",true);code.focus();return;}
    setBusy(true);tell("Łączenie…");
    try{session=await(action==="create"?client.create(nick,roomName.value):client.join(nick,code.value));epoch++;render();tell("Połączono z pokojem.");stop();timer=window.setInterval(()=>void refresh(),2500);roomCode.focus();}
    catch(error){tell(error instanceof Error?error.message:"Nie udało się połączyć.",true);}
    finally{setBusy(false);}
  }
  open.addEventListener("click",show);back.addEventListener("click",returnHome);
  code.addEventListener("input",()=>{code.value=normalizeCode(code.value);});
  create.addEventListener("submit",e=>{e.preventDefault();void connect("create");});
  join.addEventListener("submit",e=>{e.preventDefault();void connect("join");});
  ready.addEventListener("click",async()=>{
    if(!session||busy)return;const current=session;epoch++;setBusy(true);
    try{const data=await client.ready(current,!current.room.players.find(p=>p.id===current.room.selfId)?.ready);if(session===current){session={...current,room:data.room};render();tell("Zmieniono gotowość.");}}
    catch(e){tell(e instanceof Error?e.message:"Błąd połączenia.",true);}finally{setBusy(false);}
  });
  copy.addEventListener("click",async()=>{
    if(!session)return;const value=session.room.code;
    try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(value);else{const input=document.createElement("textarea");input.value=value;input.style.position="fixed";input.style.opacity="0";panel.append(input);input.select();const ok=document.execCommand("copy");input.remove();if(!ok)throw Error();}tell("Skopiowano kod pokoju: "+value);}
    catch{tell("Kod pokoju: "+value+". Możesz go zaznaczyć i skopiować ręcznie.");}
  });
  leave.addEventListener("click",async()=>{
    if(!session||busy)return;const current=session;epoch++;setBusy(true);stop();
    try{await client.leave(current);}catch{/* Server expires abandoned sessions. */}
    finally{session=undefined;setBusy(false);entry.hidden=false;lobby.hidden=true;back.hidden=false;tell("Opuszczono pokój.");open.focus();nickname.focus();}
  });
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!panel.hidden&&!session&&!busy)returnHome();});
  window.addEventListener("pagehide",()=>{if(session)void client.leave(session).catch(()=>{});});
  const invited=normalizeCode(new URLSearchParams(location.search).get("room")??"");
  if(invited.length===6){code.value=invited;show();}
}
