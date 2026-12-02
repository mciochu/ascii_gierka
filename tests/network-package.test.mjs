import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

test("packaged network runtime contains the complete spatial simulation and starts a rooftop match",()=>{
 const root=fileURLToPath(new URL("../",import.meta.url));
 const dir=mkdtempSync(join(tmpdir(),"dominium-runtime-package-"));
 try{
  execFileSync("bash",[join(root,"bin/package-network-runtime.sh"),root,dir],{stdio:"pipe"});
  const out=execFileSync(process.execPath,["--input-type=module","-e",`
   import {createGameSession} from "./src/engine/game-session.mjs";
   const game=createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0);
   const lord=game.snapshot(0).entities.find(e=>e.side===0&&e.type==="lord");
   console.log(JSON.stringify({height:lord.heightZ,platform:lord.platformId}));
  `],{cwd:dir,encoding:"utf8"});
  const state=JSON.parse(out);assert.equal(state.height,75);assert.match(state.platform,/:roof$/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
