import {createGameSession,restoreGameSession} from "./game-session.mjs";

/** Headless local adapter. No DOM, HTTP or independent rule implementation.
 * UI migration must be completed before replacing the legacy browser controller. */
export function createLocalSession(players,{self=0,now=0,scenario,checkpoint}={}){
 const session=checkpoint?restoreGameSession(checkpoint,now):createGameSession(players,now,{scenario});
 const ids=(checkpoint?.sides??players).map(p=>p.id);
 session.snapshot(self); // validate viewer immediately
 return {
  snapshot:()=>session.snapshot(self),
  advance:timestamp=>session.advance(timestamp,ids),
  command:command=>{session.command(self,command);return session.snapshot(self);},
  commandFor:(side,command)=>session.command(side,command),
  checkpoint:()=>session.checkpoint(),
 };
}
