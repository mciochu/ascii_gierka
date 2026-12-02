import type {LobbyClient,LobbySession} from "./client";
import {launchGameRuntime,type GameRuntime} from "../runtime/game-runtime";
import {GameSocket} from "../networking/game-socket";

export async function launchSharedGame(client:LobbyClient,session:LobbySession):Promise<void>{
 const socket=new GameSocket(session);const initial=await socket.open();let closed=false;
 const runtime:GameRuntime={mode:"remote",initial,get closed(){return closed;},fetch:async()=>socket.snapshot(),command:command=>socket.command(command),subscribe:(listener,status)=>socket.subscribe(listener,status),exit:async()=>{if(closed)return;closed=true;socket.close();try{await client.leave(session);}catch{/* Return to menu even if the room already expired. */}finally{location.reload();}}};
 runtime.chat={send:text=>socket.sendChat(text),subscribe:listener=>socket.subscribeChat(listener)};
 window.addEventListener("pagehide",()=>{if(!closed){closed=true;socket.close();}},{once:true});
 try{await launchGameRuntime(runtime);}catch(error){closed=true;socket.close();throw error;}
}
