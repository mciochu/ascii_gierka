import type {LobbyClient,LobbySession} from "./client";
import type {MatchSnapshot,MatchCommand} from "./rules";

/** A network runtime feeds the existing game UI. No local simulation or save writes. */
export interface NetworkRuntime {
 initial:MatchSnapshot;
 fetch():Promise<MatchSnapshot>;
 command(command:MatchCommand):Promise<MatchSnapshot>;
 exit():Promise<void>;
}
let pending:NetworkRuntime|undefined;
export function takeNetworkRuntime():NetworkRuntime|undefined{
 const value=pending;pending=undefined;return value;
}
export async function launchSharedGame(client:LobbyClient,session:LobbySession):Promise<void>{
 const initial=(await client.match(session)).match;
 const app=document.querySelector<HTMLElement>("#app")!;
 const menu=document.querySelector<HTMLElement>("#start-menu")!;
 pending={initial,fetch:async()=>(await client.match(session)).match,command:async command=>(await client.command(session,command)).match,exit:async()=>{try{await client.leave(session);}finally{location.reload();}}};
 app.hidden=false;app.classList.add("game-loading");app.inert=true;
 try{
  await import("../main");
  app.classList.remove("game-loading");app.inert=false;menu.hidden=true;
 }catch(error){pending=undefined;app.hidden=true;app.classList.remove("game-loading");throw error;}
}
