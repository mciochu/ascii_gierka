import type {LobbyClient,LobbySession} from "./client";
import {setGameRuntime, takeNetworkRuntime} from "../runtime/game-runtime";
import {GameSocket} from "../networking/game-socket";

export async function launchSharedGame(client:LobbyClient,session:LobbySession):Promise<void>{
 const socket=new GameSocket(session);const initial=await socket.open();
 const app=document.querySelector<HTMLElement>("#app")!;
 const menu=document.querySelector<HTMLElement>("#start-menu")!;
 let closed=false;
 setGameRuntime({mode:"remote",initial,get closed(){return closed;},fetch:async()=>socket.snapshot(),command:command=>socket.command(command),subscribe:(listener,status)=>socket.subscribe(listener,status),exit:async()=>{if(closed)return;closed=true;socket.close();try{await client.leave(session);}finally{location.reload();}}});
 window.addEventListener("pagehide",()=>{if(!closed){closed=true;socket.close();}},{once:true});
 app.hidden=false;app.classList.add("game-loading");app.inert=true;
 try{
  await import("../main");
  app.classList.remove("game-loading");app.inert=false;menu.hidden=true;
 }catch(error){socket.close();takeNetworkRuntime();app.inert=false;app.hidden=true;app.classList.remove("game-loading");throw error;}
}
