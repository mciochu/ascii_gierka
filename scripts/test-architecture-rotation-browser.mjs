import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||"playwright");
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-rotation-visual");
const port=Number(process.env.DOMINIUM_TEST_PORT||4499);
const url="http://127.0.0.1:"+port+"/dominium/scripts/fixtures/architecture-rotation.html";
await mkdir(out,{recursive:true});
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"ignore"});
let browser;
try{
 for(let i=0;i<80;i++){try{if((await fetch(url)).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1320,height:940},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(url);await page.waitForFunction(()=>window.architectureReady,undefined,{timeout:30000});
 const hashes=[];
 for(let q=0;q<4;q++){
  await page.evaluate(q=>window.renderQuarter(q),q);
  const bytes=await page.locator("canvas").screenshot({path:resolve(out,"quarter-"+q+".png")});
  hashes.push(createHash("sha256").update(bytes).digest("hex"));
 }
 assert.equal(new Set(hashes).size,4,"camera rotations must produce different raster views");
 await page.evaluate(()=>window.renderQuarter(0,true));await page.locator("canvas").screenshot({path:resolve(out,"flat.png")});
 assert.deepEqual(errors,[]);console.log("PASS: 12 representative models, 4 rotations and flat view; screenshots:",out);
}finally{await browser?.close();server.kill();}
