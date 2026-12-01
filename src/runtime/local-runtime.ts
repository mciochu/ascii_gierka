import {createLocalSession,type SessionParticipant} from "../engine/local-session.mjs";
import {initRustEngine} from "../engine/rust-engine.ts";
import {setGameRuntime,type NetworkRuntime} from "../multiplayer/shared-runtime.ts";
import type {MatchSnapshot} from "../engine/game-definitions.ts";
import type {ScenarioConfig} from "../maps/session-scenarios.ts";

export async function prepareLocalRuntime(scenario:ScenarioConfig):Promise<void>{
 await initRustEngine();
 const participants:SessionParticipant[]=[{id:"local",nick:"Ty"},...Array.from({length:(scenario.participants??2)-1},(_,i):SessionParticipant=>({id:i===0?"ai":"ai-"+i,nick:"Lord AI "+(i+1),controller:"ai"}))];
 let session=createLocalSession(participants,{scenario}),clock=0,wall=performance.now(),paused=false,closed=false,rate=40;
 const key="dominium.session.v1."+scenario.id+"."+scenario.size+((scenario.participants??2)!==2?"."+scenario.participants:"");
 const view=():MatchSnapshot=>({...session.snapshot(),paused});
 const advance=()=>{const now=performance.now();if(!paused){clock+=Math.min(500,Math.max(0,now-wall))*rate/40;session.advance(clock);}wall=now;return view();};
 const runtime:NetworkRuntime={
  mode:"local",initial:view(),get closed(){return closed;},
  fetch:async()=>advance(),
  command:async command=>{advance();if(paused)throw Error("Gra jest wstrzymana.");return session.command(command);},
  pause:value=>{advance();paused=value;return view();},
  speed:value=>{advance();rate=Math.max(20,Math.min(90,Math.round(value)));return rate;},
  save:()=>{advance();localStorage.setItem(key,JSON.stringify(session.checkpoint()));},
  load:()=>{const raw=localStorage.getItem(key);if(!raw)throw Error("Brak zapisu wspólnego silnika. Starsze zapisy pozostają zachowane.");const next=createLocalSession(participants,{scenario,checkpoint:JSON.parse(raw)});session=next;clock=0;wall=performance.now();paused=false;return view();},
  exit:async()=>{closed=true;location.reload();}
 };
 setGameRuntime(runtime);
}
