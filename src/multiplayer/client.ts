export interface LobbyPlayer {id:string;nick:string;ready:boolean}
export interface LobbyRoom {code:string;name:string;hostId:string;selfId:string;capacity:number;players:LobbyPlayer[];phase:"lobby"}
export interface LobbySession {token:string;room:LobbyRoom}
export class LobbyRequestError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}
export class LobbyClient {
  private endpoint=import.meta.env.BASE_URL+"api/lobby/";
  private async request<T>(action:string,body:object,keepalive=false):Promise<T>{
    let response:Response;
    try{response=await fetch(this.endpoint+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",keepalive,signal:keepalive?undefined:AbortSignal.timeout(8000)});}
    catch{throw new LobbyRequestError(0,"Brak połączenia z serwerem lobby.");}
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw new LobbyRequestError(response.status,data?.error??"Serwer lobby jest niedostępny.");
    return data as T;
  }
  create(nick:string,name:string){return this.request<LobbySession>("create",{nick,name});}
  join(nick:string,code:string){return this.request<LobbySession>("join",{nick,code:normalizeCode(code)});}
  state(session:LobbySession){return this.request<{room:LobbyRoom}>("state",{code:session.room.code,token:session.token});}
  ready(session:LobbySession,ready:boolean){return this.request<{room:LobbyRoom}>("ready",{code:session.room.code,token:session.token,ready});}
  leave(session:LobbySession){return this.request<{ok:boolean}>("leave",{code:session.room.code,token:session.token},true);}
}
export function normalizeCode(code:string):string{return code.trim().toUpperCase().replace(/[^A-Z2-9]/g,"").slice(0,6);}
