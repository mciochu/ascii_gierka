import type {MatchSnapshot, MatchCommand} from "../engine/game-definitions.ts";
export type ChatMessage={author:string;text:string};

/** The browser UI consumes a session through the same contract in both modes. */
export interface GameRuntime {
 mode:"local"|"remote";
 subscribe?(listener:(snapshot:MatchSnapshot)=>void,status?:(message:string)=>void):()=>void;
 chat?:{send(text:string):boolean;subscribe(listener:(message:ChatMessage)=>void):()=>void};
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
let pending:GameRuntime|undefined;
export function takeGameRuntime():GameRuntime|undefined{
 const value=pending;pending=undefined;return value;
}

/** One browser bootstrap for every transport. The renderer never chooses a simulation. */
export async function launchGameRuntime(runtime:GameRuntime):Promise<void>{
 if(pending)throw Error("Sesja jest już przygotowana.");
 const app=document.querySelector<HTMLElement>("#app")!;
 const menu=document.querySelector<HTMLElement>("#start-menu")!;
 pending=runtime;app.hidden=false;app.classList.add("game-loading");app.inert=true;
 try{
  await import("../main");
  app.classList.remove("game-loading");app.inert=false;menu.hidden=true;
 }catch(error){pending=undefined;app.inert=false;app.hidden=true;app.classList.remove("game-loading");menu.hidden=false;throw error;}
}
