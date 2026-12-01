import { randomBytes, randomInt } from "node:crypto";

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
      room.players=room.players.filter(p=>p.seen>=cutoff);
      if(!room.players.length){rooms.delete(code);continue;}
      if(!room.players.some(p=>p.id===room.hostId))room.hostId=room.players[0].id;
    }
  }
  function player(nick){
    return {id:tokenGenerator(),token:tokenGenerator(),nick:clean(nick,2,24,"Nick"),ready:false,seen:now()};
  }
  function view(room,p){
    return {code:room.code,name:room.name,hostId:room.hostId,selfId:p.id,capacity:MAX_PLAYERS,visibility:room.visibility,
      players:room.players.map(({id,nick,ready})=>({id,nick,ready})),phase:"lobby"};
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
  function handle(action,body){
    prune();
    if(action==="list")return {rooms:[...rooms.values()].filter(r=>r.visibility==="public").map(r=>({code:r.code,name:r.name,host:r.players.find(p=>p.id===r.hostId)?.nick??"",players:r.players.length,capacity:MAX_PLAYERS})).sort((a,b)=>Number(a.players>=a.capacity)-Number(b.players>=b.capacity))};
    if(action==="create"){
      if(rooms.size>=MAX_ROOMS)fail(503,"Limit pokoi osiągnięty. Spróbuj później.");
      const p=player(body.nick),name=clean(body.name,2,36,"Nazwa pokoju");
      const visibility=body.visibility??"public";
      if(visibility!=="public"&&visibility!=="private")fail(400,"Nieprawidłowa widoczność pokoju.");
      let code;for(let i=0;i<50;i++){const c=codeGenerator();if(!rooms.has(c)){code=c;break;}}
      if(!code)fail(503,"Nie można utworzyć kodu.");
      const room={code,name,visibility,hostId:p.id,players:[p]};rooms.set(code,room);
      return {token:p.token,room:view(room,p)};
    }
    const room=getRoom(body.code);
    if(action==="join"){
      if(room.players.length>=MAX_PLAYERS)fail(409,"Pokój jest pełny.");
      const p=player(body.nick);
      if(room.players.some(o=>o.nick.toLocaleLowerCase("pl")===p.nick.toLocaleLowerCase("pl")))fail(409,"Ten nick jest już zajęty w pokoju.");
      room.players.push(p);return {token:p.token,room:view(room,p)};
    }
    const p=auth(room,body.token);
    if(action==="leave"){
      room.players=room.players.filter(o=>o!==p);
      if(!room.players.length)rooms.delete(room.code);else if(room.hostId===p.id)room.hostId=room.players[0].id;
      return {ok:true};
    }
    if(action==="ready"){if(typeof body.ready!=="boolean")fail(400,"Nieprawidłowy stan gotowości.");p.ready=body.ready;}
    else if(action!=="state")fail(404,"Nieznana operacja.");
    return {room:view(room,p)};
  }
  return {handle};
}
const actions=new Set(["list","create","join","state","ready","leave"]);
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
    }catch(error){send(error instanceof LobbyError?error.status:500,{error:error instanceof LobbyError?error.message:"Błąd serwera lobby."});}
    return true;
  };
}
