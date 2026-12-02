import type {LobbySession} from "../multiplayer/client";
import type {MatchCommand,MatchSnapshot} from "../engine/game-definitions";
import {applySnapshotDelta,type SnapshotDelta} from "./snapshot-delta";
import type {ChatMessage} from "../runtime/game-runtime";
type Pending={sequence:number;command:MatchCommand;resolve:(s:MatchSnapshot)=>void;reject:(e:Error)=>void};
export class GameSocket {
 private ws?:WebSocket;
 private latest?:MatchSnapshot;
 private revision=0;
 private sequence=0;
 private ready=false;
 private closed=false;
 private fatal=false;
 private pending?:Pending;
 private retry?:number;
 private retryDelay=250;
 private listeners=new Set<(s:MatchSnapshot)=>void>();
 private statusListeners=new Set<(s:string)=>void>();
 private chatListeners=new Set<(message:ChatMessage)=>void>();
 private chatAvailable=false;
 private openResolve?: (s:MatchSnapshot)=>void;
 private openReject?: (e:Error)=>void;
 private timeout?:number;
 private heartbeat?:number;
 latency=0;
 constructor(private session:LobbySession){}
 open():Promise<MatchSnapshot>{
  return new Promise((resolve,reject)=>{this.openResolve=resolve;this.openReject=reject;this.timeout=window.setTimeout(()=>{this.fail(new Error("Nie udało się połączyć z serwerem gry."));this.close();},10000);this.connect();});
 }
 private endpoint():string{const url=new URL(import.meta.env.BASE_URL+"api/game",location.href);url.protocol=url.protocol==="https:"?"wss:":"ws:";return url.toString();}
 private status(s:string){for(const listener of this.statusListeners)listener(s);}
 private fail(error:Error){this.openReject?.(error);this.openResolve=undefined;this.openReject=undefined;this.pending?.reject(error);this.pending=undefined;}
 private connect(){
  if(this.closed||this.fatal)return;
  const ws=new WebSocket(this.endpoint());this.ws=ws;
  ws.onopen=()=>ws.send(JSON.stringify({kind:"auth",code:this.session.room.code,token:this.session.token}));
  ws.onmessage=event=>{if(this.ws!==ws||this.closed)return;try{
   const m=JSON.parse(String(event.data)) as {kind:string;revision:number;baseRevision:number;match:MatchSnapshot;delta:SnapshotDelta;lastSequence:number;sequence:number;ok:boolean;status:number;message:string;timestamp:number;chat?:boolean;author?:string;text?:string};
   if(m.kind==="welcome"){
    this.ready=true;this.retryDelay=250;this.latest=m.match;this.revision=m.revision;this.chatAvailable=m.chat===true;
    this.sequence=Math.max(m.lastSequence,this.pending?.sequence??0);
    if(this.timeout!==undefined)window.clearTimeout(this.timeout);
    this.openResolve?.(m.match);this.openResolve=undefined;this.openReject=undefined;
    this.emit();this.status("Połączono z serwerem gry.");
    if(this.pending)this.transmit();
    if(this.heartbeat===undefined)this.heartbeat=window.setInterval(()=>{if(this.ready&&this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({kind:"ping",timestamp:performance.now()}));},3000);
   }else if(m.kind==="snapshot"){this.latest=m.match;this.revision=m.revision;this.emit();}
   else if(m.kind==="delta"){
    if(!this.latest||m.baseRevision!==this.revision){ws.send(JSON.stringify({kind:"resync"}));return;}
    this.latest=applySnapshotDelta(this.latest,m.delta);this.revision=m.revision;this.emit();
   }else if(m.kind==="ack"&&this.pending?.sequence===m.sequence){
    const p=this.pending;this.pending=undefined;if(m.ok&&this.latest)p.resolve(this.latest);else p.reject(new Error(m.message||"Rozkaz odrzucony."));
   }else if(m.kind==="pong"){this.latency=Math.max(0,performance.now()-m.timestamp);}
   else if(m.kind==="chat"&&typeof m.author==="string"&&typeof m.text==="string"){
    const message={author:m.author,text:m.text};for(const listener of this.chatListeners)listener(message);
   }
   else if(m.kind==="error"){const error=new Error(m.message||"Błąd połączenia.");this.status(error.message);if([401,404,409].includes(m.status)||!this.ready){this.fatal=true;this.fail(error);ws.close();}}
  }catch{this.status("Nieprawidłowa wiadomość serwera.");ws.close();}};
  ws.onerror=()=>{};
  ws.onclose=()=>{if(this.ws!==ws)return;this.ready=false;if(this.closed||this.fatal)return;this.status("Połączenie przerwane — odzyskiwanie sesji.");this.retry=window.setTimeout(()=>this.connect(),this.retryDelay);this.retryDelay=Math.min(4000,this.retryDelay*2);};
 }
 private emit(){if(this.latest)for(const listener of this.listeners)listener(this.latest);}
 subscribe(listener:(s:MatchSnapshot)=>void,status?:(s:string)=>void):()=>void{this.listeners.add(listener);if(status)this.statusListeners.add(status);return()=>{this.listeners.delete(listener);if(status)this.statusListeners.delete(status);};}
 subscribeChat(listener:(message:ChatMessage)=>void):()=>void{this.chatListeners.add(listener);return()=>{this.chatListeners.delete(listener);};}
 sendChat(text:string):boolean{
  if(!this.chatAvailable||!this.ready||this.ws?.readyState!==WebSocket.OPEN)return false;
  this.ws.send(JSON.stringify({kind:"chat",text}));return true;
 }
 snapshot():MatchSnapshot{if(!this.latest||!this.ready)throw Error("Oczekiwanie na połączenie.");return this.latest;}
 command(command:MatchCommand):Promise<MatchSnapshot>{
  if(this.closed||this.fatal)return Promise.reject(Error("Sesja zakończona."));
  if(this.pending)return Promise.reject(Error("Oczekiwanie na potwierdzenie poprzedniego rozkazu."));
  return new Promise((resolve,reject)=>{this.pending={sequence:++this.sequence,command,resolve,reject};this.transmit();});
 }
 private transmit(){if(this.ready&&this.ws?.readyState===WebSocket.OPEN&&this.pending)this.ws.send(JSON.stringify({kind:"command",sequence:this.pending.sequence,command:this.pending.command}));}
 close(){this.closed=true;this.ready=false;if(this.retry!==undefined)window.clearTimeout(this.retry);if(this.timeout!==undefined)window.clearTimeout(this.timeout);if(this.heartbeat!==undefined)window.clearInterval(this.heartbeat);this.fail(new Error("Połączenie zamknięte."));this.ws?.close();this.listeners.clear();this.statusListeners.clear();this.chatListeners.clear();}
}
