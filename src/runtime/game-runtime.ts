import type {MatchSnapshot, MatchCommand} from "../engine/game-definitions.ts";

/** The browser UI consumes a session through the same contract in both modes. */
export interface GameRuntime {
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
let pending:GameRuntime|undefined;
export function setGameRuntime(runtime:GameRuntime):void{pending=runtime;}
export function takeNetworkRuntime():GameRuntime|undefined{
 const value=pending;pending=undefined;return value;
}
