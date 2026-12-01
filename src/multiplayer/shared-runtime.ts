import type {LobbyClient,LobbySession} from "./client";
import type {MatchSnapshot,MatchCommand} from "./rules";
import {GameSocket} from "../networking/game-socket";

/** A network runtime feeds the existing game UI. No local simulation or save writes. */
export interface NetworkRuntime {
 mode:"local"|"remote";
 subscribe?(listener:(snapshot:MatchSnapshot)=>void,status?:(message:string)=>void):()=>void;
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
 const socket=new GameSocket(session);const initial=await socket.open();
 const app=document.querySelector<HTMLElement>("#app")!;
 const menu=document.querySelector<HTMLElement>("#start-menu")!;
 let closed=false;
 pending={mode:"remote",initial,get closed(){return closed;},fetch:async()=>socket.snapshot(),command:command=>socket.command(command),subscribe:(listener,status)=>socket.subscribe(listener,status),exit:async()=>{if(closed)return;closed=true;socket.close();try{await client.leave(session);}finally{location.reload();}}};
 window.addEventListener("pagehide",()=>{if(!closed){closed=true;socket.close();}},{once:true});
 app.hidden=false;app.classList.add("game-loading");app.inert=true;
 try{
  await import("../main");
  app.classList.remove("game-loading");app.inert=false;menu.hidden=true;
 }catch(error){socket.close();pending=undefined;app.hidden=true;app.classList.remove("game-loading");throw error;}
}
