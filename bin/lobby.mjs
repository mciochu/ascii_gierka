import { randomBytes, randomInt } from "node:crypto";
import {createMatch,MatchError} from "./match.mjs";
import {DEFAULT_SCENARIO,validateScenario} from "../src/maps/session-scenarios.ts";

const ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_ROOMS=300, MAX_PLAYERS=2, TTL=120_000;
class LobbyError extends Error { constructor(status,message){super(message);this.status=status;} }
const fail=(status,message)=>{throw new LobbyError(status,message);};
const clean=(value,min,max,label)=>{
  if(typeof value!=="string")fail(400,label+" jest wymagany.");
  const name=value.trim().replace(/\s+/gu," ");
  if(name.length<min||name.length>max||/[\p{Cc}\p{Cf}]/u.test(name))fail(400,label+" musi mieć "+min+"–"+max+" znaków.");
  return name;
};
const codeOf=raw=>typeof raw==="string"?raw.trim().toUpperCase():"";
export function createLobbyStore({now=Date.now,codeGenerator=()=>Array.from({length:6},()=>ALPHABET[randomInt(ALPHABET.length)]).join(""),tokenGenerator=()=>randomBytes(24).toString("base64url")}={}){
  const rooms=new Map();
  function prune(){
    const cutoff=now()-TTL;
    for(const [code,room] of rooms){
      const expired=room.players.filter(p=>p.seen<cutoff);
      if(room.match?.phase==="playing")for(const p of expired)room.match.surrender(room.match.sideOf(p.id),"Przeciwnik utracił połączenie.");
      room.players=room.players.filter(p=>p.seen>=cutoff);
      if(!room.players.length){rooms.delete(code);continue;}
      if(!room.players.some(p=>p.id===room.hostId))room.hostId=room.players[0].id;
    }
  }
  function player(nick){
    return {id:tokenGenerator(),token:tokenGenerator(),nick:clean(nick,2,24,"Nick"),ready:false,seen:now()};
  }
  function view(room,p){
    return {code:room.code,name:room.name,hostId:room.hostId,selfId:p.id,capacity:MAX_PLAYERS,visibility:room.visibility,scenario:room.scenario,aiCount:room.aiCount,
      players:room.players.map(({id,nick,ready})=>({id,nick,ready})),phase:room.match?.phase??"lobby"};
  }
  function getRoom(raw){
    const code=codeOf(raw);
    if(!/^[A-Z2-9]{6}$/.test(code))fail(400,"Wpisz sześcioznakowy kod pokoju.");
    const room=rooms.get(code);if(!room)fail(404,"Pokój nie istnieje lub wygasł.");return room;
  }
  function auth(room,token){
    const p=room.players.find(p=>p.token===token);
    if(!p)fail(401,"Sesja pokoju wygasła. Dołącz ponownie.");
    p.seen=now();return p;
  }
  function advanceAll(){
    prune();
    const timestamp=now();
    for(const room of rooms.values())if(room.match?.phase==="playing"){
      room.match.advance(timestamp,room.players.filter(q=>q.seen>=timestamp-15000).map(q=>q.id));
    }
  }
  function handle(action,body){
    prune();
    if(action==="list")return {rooms:[...rooms.values()].filter(r=>r.visibility==="public"&&!r.match).map(r=>({code:r.code,name:r.name,host:r.players.find(p=>p.id===r.hostId)?.nick??"",players:r.players.length,capacity:MAX_PLAYERS})).sort((a,b)=>Number(a.players>=a.capacity)-Number(b.players>=b.capacity))};
    if(action==="create"){
      if(rooms.size>=MAX_ROOMS)fail(503,"Limit pokoi osiągnięty. Spróbuj później.");
      const p=player(body.nick),name=clean(body.name,2,36,"Nazwa pokoju");
      const visibility=body.visibility??"public";
      if(visibility!=="public"&&visibility!=="private")fail(400,"Nieprawidłowa widoczność pokoju.");
      let code;for(let i=0;i<50;i++){const c=codeGenerator();if(!rooms.has(c)){code=c;break;}}
      if(!code)fail(503,"Nie można utworzyć kodu.");
      const aiCount=body.aiCount??0;if(!Number.isInteger(aiCount)||aiCount<0||aiCount>2)fail(400,"Nieprawidłowa liczba lordów AI.");
      const scenario={...DEFAULT_SCENARIO,...body.scenario,participants:2+aiCount};try{validateScenario(scenario);}catch{fail(400,"Nieprawidłowa konfiguracja mapy.");}
      const room={code,name,visibility,hostId:p.id,players:[p],scenario,aiCount};rooms.set(code,room);
      return {token:p.token,room:view(room,p)};
    }
    const room=getRoom(body.code);
    if(action==="join"){
      if(room.match)fail(409,"Mecz już się rozpoczął.");
      if(room.players.length>=MAX_PLAYERS)fail(409,"Pokój jest pełny.");
      const p=player(body.nick);
      if(room.players.some(o=>o.nick.toLocaleLowerCase("pl")===p.nick.toLocaleLowerCase("pl")))fail(409,"Ten nick jest już zajęty w pokoju.");
      room.players.push(p);return {token:p.token,room:view(room,p)};
    }
    const p=auth(room,body.token);
    if(action==="leave"){
      if(room.match?.phase==="playing")room.match.surrender(room.match.sideOf(p.id),"Przeciwnik opuścił mecz.");
      room.players=room.players.filter(o=>o!==p);
      if(!room.players.length)rooms.delete(room.code);else if(room.hostId===p.id)room.hostId=room.players[0].id;
      return {ok:true};
    }
    if(action==="start"){
      if(room.match)fail(409,"Mecz już rozpoczęty.");
      if(p.id!==room.hostId)fail(403,"Tylko gospodarz może rozpocząć mecz.");
      if(room.players.length!==2||!room.players.every(q=>q.ready&&q.seen>=now()-15000))fail(409,"Obaj gracze muszą być połączeni i gotowi.");
      if([...rooms.values()].filter(r=>!!r.match).length>=20)fail(503,"Limit aktywnych meczów.");
      const participants=[...room.players,...Array.from({length:room.aiCount},(_,i)=>({id:"ai-"+i,nick:"Lord AI "+(i+1),controller:"ai"}))];
      const allocated=[...rooms.values()].filter(r=>r.match?.phase==="playing").reduce((n,r)=>n+r.scenario.size**2,0);
      if(allocated+room.scenario.size**2>1600000)fail(503,"Limit pamięci aktywnych map.");
      room.match=createMatch(participants,now(),{scenario:room.scenario});
      return {room:view(room,p)};
    }
    if(action==="match"||action==="command"||action==="socket-auth"||action==="socket-command"){
      if(!room.match)fail(409,"Mecz nie został rozpoczęty.");
      const side=room.match.sideOf(p.id);if(side===undefined)fail(403,"Nie jesteś graczem tego meczu.");
      room.match.advance(now(),room.players.filter(q=>q.seen>=now()-15000).map(q=>q.id));
      if(action==="socket-auth")return {match:room.match.snapshot(side),lastSequence:p.sequence??0};
      if(action==="socket-command"){
        const seq=body.sequence,last=p.sequence??0;
        if(!Number.isSafeInteger(seq)||seq<1)fail(400,"Nieprawidłowy numer rozkazu.");
        if(seq<=last){const ack=p.commandResults?.get(seq);if(!ack)fail(409,"Potwierdzenie rozkazu wygasło.");return {ack,match:room.match.snapshot(side)};}
        if(seq!==last+1)fail(409,"Nieprawidłowa kolejność rozkazów.");
        let ack={sequence:seq,ok:true,status:200};
        const timestamp=now();const bucket=p.commandBucket??={tokens:32,time:timestamp};bucket.tokens=Math.min(32,bucket.tokens+Math.max(0,timestamp-bucket.time)*0.02);bucket.time=timestamp;
        try{if(bucket.tokens<1)fail(429,"Limit rozkazów.");bucket.tokens--;room.match.command(side,body.command);}
        catch(error){if(!(error instanceof MatchError||error instanceof LobbyError))throw error;ack={sequence:seq,ok:false,status:error.status,message:error.message};}
        p.sequence=seq;p.commandResults??=new Map();p.commandResults.set(seq,ack);if(p.commandResults.size>128)p.commandResults.delete(p.commandResults.keys().next().value);
        return {ack,match:room.match.snapshot(side)};
      }
      if(action==="command"){
        if(p.lastCommand!==undefined&&now()-p.lastCommand<80)fail(429,"Zbyt wiele rozkazów. Spróbuj ponownie.");
        p.lastCommand=now();room.match.command(side,body.command);
      }
      return {match:room.match.snapshot(side)};
    }
    if(action==="ready"){if(room.match)fail(409,"Mecz już rozpoczęty.");if(typeof body.ready!=="boolean")fail(400,"Nieprawidłowy stan gotowości.");p.ready=body.ready;}
    else if(action!=="state")fail(404,"Nieznana operacja.");
    return {room:view(room,p)};
  }
  return {handle,advanceAll};
}
const actions=new Set(["list","create","join","state","ready","leave","start","match","command"]);
export function createLobbyHandler(store=createLobbyStore()){
  return async function lobby(req,res,pathname){
    const prefix="/api/lobby/";
    if(!pathname.startsWith(prefix))return false;
    const action=pathname.slice(prefix.length);
    const send=(status,body)=>{
      if(res.writableEnded||res.destroyed)return;
      res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
      res.end(JSON.stringify(body));
    };
    if(!actions.has(action)){send(404,{error:"Nieznana operacja."});return true;}
    if(req.method!=="POST"){send(405,{error:"Wymagany POST."});return true;}
    if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??"")){send(415,{error:"Wymagany JSON."});return true;}
    if(req.headers["sec-fetch-site"]==="cross-site"){send(403,{error:"Niedozwolone pochodzenie."});return true;}
    try{
      let length=0;const chunks=[];
      for await(const chunk of req){length+=chunk.length;if(length>4096){send(413,{error:"Za duże żądanie."});return true;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail(400,"Nieprawidłowy JSON.");}
      if(!body||typeof body!=="object"||Array.isArray(body))fail(400,"Nieprawidłowe dane.");
      send(200,store.handle(action,body));
    }catch(error){send(error instanceof LobbyError||error instanceof MatchError?error.status:500,{error:error instanceof LobbyError||error instanceof MatchError?error.message:"Błąd serwera lobby."});}
    return true;
  };
}
