import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||"playwright");
const port=Number(process.env.DOMINIUM_TEST_PORT||4513),out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-projectile-visual");
const url="http://127.0.0.1:"+port+"/dominium/scripts/fixtures/projectile-flight.html";await mkdir(out,{recursive:true});
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"ignore"});
let browser;
try{
 for(let i=0;i<80;i++){try{if((await fetch(url)).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1200,height:900},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>window.projectileReady,undefined,{timeout:30000});
 for(const flat of [false,true])for(let q=0;q<4;q++){
  assert.equal(await page.evaluate(({q,flat})=>window.verifyQuarter(q,flat),{q,flat}),8);
  await page.locator("canvas").screenshot({path:resolve(out,(flat?"flat":"iso")+"-"+q+".png")});
 }
 assert.deepEqual(errors,[]);console.log("PASS: 8 classes × 4 rotations × 2 views; actual Pixi transform, curved interpolation, pause");
}finally{await browser?.close();server.kill();}
