import {WebSocketServer,WebSocket} from "ws";
import {createSnapshotDelta} from "../src/networking/snapshot-delta.ts";
const OPEN=WebSocket.OPEN;
export function attachGameSocket(server,store){
 const wss=new WebSocketServer({noServer:true,maxPayload:8192,perMessageDeflate:false});
 const sessions=new Map();
 function upgrade(req,socket,head){
  let path;try{path=new URL(req.url,"http://localhost").pathname;}catch{socket.destroy();return;}
  if(path!=="/api/game"&&path!=="/dominium/api/game"){socket.destroy();return;}
  let sameOrigin=false;try{sameOrigin=new URL(req.headers.origin).host===req.headers.host;}catch{}
  if(!sameOrigin){socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");socket.destroy();return;}
  if(wss.clients.size>=100){socket.destroy();return;}
  wss.handleUpgrade(req,socket,head,ws=>wss.emit("connection",ws,req));
 }
 server.on("upgrade",upgrade);
 const send=(ws,message)=>{if(ws.readyState!==OPEN)return false;if(ws.bufferedAmount>1024*1024){ws.terminate();return false;}ws.send(JSON.stringify(message));return true;};
 function publish(ws,match,force=false){
  const c=ws.session;if(!c)return;
  const revision=c.revision+1;
  const message=force||!c.previous||revision%50===0?{kind:"snapshot",revision,match}:{kind:"delta",revision,baseRevision:c.revision,delta:createSnapshotDelta(c.previous,match)};
  if(send(ws,message)){c.previous=match;c.revision=revision;}
 }
 wss.on("connection",ws=>{
  ws.alive=true;ws.on("pong",()=>ws.alive=true);ws.on("error",()=>{});
  const authTimer=setTimeout(()=>ws.close(1008,"Authentication timeout"),5000);authTimer.unref();
  ws.on("close",()=>{clearTimeout(authTimer);if(ws.session&&sessions.get(ws.session.token)===ws)sessions.delete(ws.session.token);});
  ws.on("message",raw=>{
   let m;try{m=JSON.parse(raw.toString());}catch{ws.close(1008,"Invalid JSON");return;}
   if(!m||typeof m!=="object"||Array.isArray(m)){ws.close(1008,"Invalid message");return;}
   try{
    if(!ws.session){
     if(m.kind!=="auth"||typeof m.code!=="string"||typeof m.token!=="string"){ws.close(1008,"Authentication required");return;}
     const result=store.handle("socket-auth",{code:m.code,token:m.token});
     const old=sessions.get(m.token);if(old&&old!==ws)old.terminate();
     ws.session={code:m.code.trim().toUpperCase(),token:m.token,revision:1,previous:result.match,lastChat:0};sessions.set(m.token,ws);clearTimeout(authTimer);
     send(ws,{kind:"welcome",revision:1,match:result.match,lastSequence:result.lastSequence,chat:true});return;
    }
    const {code,token}=ws.session;
    if(m.kind==="command"){
     const {ack,match}=store.handle("socket-command",{code,token,sequence:m.sequence,command:m.command});
     publish(ws,match);send(ws,{kind:"ack",...ack});
    }else if(m.kind==="resync"){publish(ws,store.handle("socket-auth",{code,token}).match,true);}
    else if(m.kind==="chat"){
     const message=typeof m.text==="string"?m.text.trim():"",now=Date.now();
     if(!message||message.length>240||/[\u0000-\u001f\u007f]/.test(message)){
      send(ws,{kind:"error",status:400,message:"Wpisz wiadomość do 240 znaków."});return;
     }
     if(now-ws.session.lastChat<750){send(ws,{kind:"error",status:429,message:"Zaczekaj chwilę przed kolejną wiadomością."});return;}
     const {match}=store.handle("socket-auth",{code,token});
     const author=match.players[match.self]?.nick;
     if(!author)return;
     ws.session.lastChat=now;
     for(const peer of sessions.values())if(peer.session.code===code)send(peer,{kind:"chat",author,text:message});
    }
    else if(m.kind==="ping"){send(ws,{kind:"pong",timestamp:m.timestamp});}
    else ws.close(1008,"Unknown message");
   }catch(error){send(ws,{kind:"error",status:error.status??500,message:error.status?error.message:"Błąd serwera gry."});if(!ws.session||error.status===401||error.status===404||error.status===409)ws.close(1008,"Session error");}
  });
 });
 const sync=setInterval(()=>{
  for(const ws of wss.clients){
   if(!ws.session||ws.readyState!==OPEN)continue;
   try{const {code,token}=ws.session;publish(ws,store.handle("socket-auth",{code,token}).match);}
   catch(error){send(ws,{kind:"error",status:error.status??500,message:error.status?error.message:"Błąd sesji."});ws.close(1008,"Session expired");}
  }
 },100);sync.unref();
 const heartbeat=setInterval(()=>{for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue;}ws.alive=false;ws.ping();}},5000);heartbeat.unref();
 const close=()=>{clearInterval(sync);clearInterval(heartbeat);server.off("upgrade",upgrade);for(const ws of wss.clients)ws.terminate();wss.close();};
 server.on("close",close);return {close};
}
