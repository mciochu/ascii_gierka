import type {LobbyClient,LobbySession} from "./client";
import type {MatchSnapshot,MatchCommand} from "./rules";

/** A network runtime feeds the existing game UI. No local simulation or save writes. */
export interface NetworkRuntime {
 mode:"local"|"remote";
 initial:MatchSnapshot;
 pause?(paused:boolean):MatchSnapshot;
 speed?(rate:number):number;
 save?():void;
 load?():MatchSnapshot;
 readonly closed:boolean;
 fetch():Promise<MatchSnapshot>;
 command(command:MatchCommand):Promise<MatchSnapshot>;
 exit():Promise<void>;
}
let pending:NetworkRuntime|undefined;
export function setGameRuntime(runtime:NetworkRuntime):void{pending=runtime;}
export function takeNetworkRuntime():NetworkRuntime|undefined{
 const value=pending;pending=undefined;return value;
}
export async function launchSharedGame(client:LobbyClient,session:LobbySession):Promise<void>{
 const initial=(await client.match(session)).match;
 const app=document.querySelector<HTMLElement>("#app")!;
 const menu=document.querySelector<HTMLElement>("#start-menu")!;
 let closed=false;
 pending={mode:"remote",initial,get closed(){return closed;},fetch:async()=>(await client.match(session)).match,command:async command=>(await client.command(session,command)).match,exit:async()=>{if(closed)return;closed=true;try{await client.leave(session);}finally{location.reload();}}};
 window.addEventListener("pagehide",()=>{if(!closed){closed=true;void client.leave(session).catch(()=>{});}},{once:true});
 app.hidden=false;app.classList.add("game-loading");app.inert=true;
 try{
  await import("../main");
  app.classList.remove("game-loading");app.inert=false;menu.hidden=true;
 }catch(error){pending=undefined;app.hidden=true;app.classList.remove("game-loading");throw error;}
}
