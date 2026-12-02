import type {MatchSnapshot,MatchCommand} from "./rules";
import type {ScenarioConfig} from "../maps/session-scenarios";
export interface LobbyPlayer {id:string;nick:string;ready:boolean}
export type RoomVisibility="public"|"private";
export interface RoomSummary {code:string;name:string;host:string;players:number;capacity:number}
export interface LobbyRoom {code:string;name:string;hostId:string;selfId:string;capacity:number;visibility:RoomVisibility;scenario:ScenarioConfig;aiCount:number;players:LobbyPlayer[];phase:"lobby"|"playing"|"finished"}
export interface LobbySession {token:string;room:LobbyRoom}
export class LobbyRequestError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}
export class LobbyClient {
  private endpoint=import.meta.env.BASE_URL+"api/lobby/";
  private async request<T>(action:string,body:object,keepalive=false):Promise<T>{
    let response:Response;
    try{response=await fetch(this.endpoint+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",keepalive,signal:AbortSignal.timeout(8000)});}
    catch{throw new LobbyRequestError(0,"Brak połączenia z serwerem lobby.");}
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw new LobbyRequestError(response.status,data?.error??"Serwer lobby jest niedostępny.");
    return data as T;
  }
  list(){return this.request<{rooms:RoomSummary[]}>("list",{});}
  create(nick:string,name:string,visibility:RoomVisibility="public",scenario?:ScenarioConfig,aiCount=0){return this.request<LobbySession>("create",{nick,name,visibility,scenario,aiCount});}
  join(nick:string,code:string){return this.request<LobbySession>("join",{nick,code:normalizeCode(code)});}
  start(session:LobbySession){return this.request<{room:LobbyRoom}>("start",{code:session.room.code,token:session.token});}
  match(session:LobbySession){return this.request<{match:MatchSnapshot;lastSequence:number}>("match",{code:session.room.code,token:session.token});}
  command(session:LobbySession,command:MatchCommand,sequence:number){return this.request<{match:MatchSnapshot}>("command",{code:session.room.code,token:session.token,command,sequence});}
  state(session:LobbySession){return this.request<{room:LobbyRoom}>("state",{code:session.room.code,token:session.token});}
  ready(session:LobbySession,ready:boolean){return this.request<{room:LobbyRoom}>("ready",{code:session.room.code,token:session.token,ready});}
  leave(session:LobbySession){return this.request<{ok:boolean}>("leave",{code:session.room.code,token:session.token},true);}
}
export function normalizeCode(code:string):string{return code.trim().toUpperCase().replace(/[^A-Z2-9]/g,"").slice(0,6);}
