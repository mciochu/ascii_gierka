import {createRequire} from "node:module";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.DOMINIUM_URL||"http://127.0.0.1:4399/dominium/";
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-chat-tests");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const errors=[],checks=[];
async function open(width,height){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});
 const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 await page.goto(base,{waitUntil:"domcontentloaded"});
 await page.locator("#multiplayer-button").click();
 await page.locator("#mp-entry").waitFor({state:"visible"});
 return page;
}
async function waitText(page,selector,expected){await page.waitForFunction(([s,t])=>document.querySelector(s)?.textContent?.includes(t),[selector,expected],{timeout:15000});}
async function fit(page){
 const d=await page.locator(".start-panel").evaluate(e=>({width:e.clientWidth,scrollWidth:e.scrollWidth}));
 assert.ok(d.scrollWidth<=d.width+2,JSON.stringify(d));
}
try{
 const host=await open(1440,900),guest=await open(390,844);
 const initial=await host.locator("#mp-nick").inputValue();assert.ok(initial.length>=2);
 await host.reload();await host.locator("#multiplayer-button").click();assert.equal(await host.locator("#mp-nick").inputValue(),initial);
 await host.locator("#mp-nick").fill("Gospodarz");await host.reload();await host.locator("#multiplayer-button").click();assert.equal(await host.locator("#mp-nick").inputValue(),"Gospodarz");checks.push("random and persistent nickname");
 await fit(host);await fit(guest);
 await host.screenshot({path:resolve(out,"multiplayer-entry-desktop.png")});
 await guest.screenshot({path:resolve(out,"multiplayer-entry-mobile.png")});
 await host.locator("#mp-nick").fill("Gospodarz");await host.locator("#mp-name").fill("Próba oblężenia");
 await host.locator("#mp-create button").click();
 await host.locator("#mp-lobby").waitFor({state:"visible"});
 const code=(await host.locator("#mp-room-code").textContent()).trim();assert.match(code,/^[A-Z2-9]{6}$/);
 await waitText(host,"#mp-count","1 / 2");checks.push("create");
 await guest.locator("#mp-nick").fill("Rycerz");
 await guest.locator('[data-room-code="'+code+'"]').waitFor({state:"visible"});
 await guest.screenshot({path:resolve(out,"multiplayer-public-list-mobile.png")});
 await guest.locator('[data-room-code="'+code+'"]').click();checks.push("join from public list");
 await guest.locator("#mp-lobby").waitFor({state:"visible"});
 await waitText(host,"#mp-count","2 / 2");await waitText(guest,"#mp-count","2 / 2");await waitText(host,"#mp-members","Rycerz");checks.push("two browser contexts");
 await guest.locator("#mp-ready").click();await guest.waitForFunction(()=>document.querySelector("#mp-ready").getAttribute("aria-pressed")==="true");
 await host.waitForFunction(()=>[...document.querySelectorAll(".mp-member")].some(e=>e.textContent.includes("Rycerz")&&e.querySelector(".mp-ready-state")?.dataset.ready==="true"));checks.push("ready synced");
 await fit(host);await fit(guest);
 await host.screenshot({path:resolve(out,"multiplayer-lobby-desktop.png")});
 await guest.screenshot({path:resolve(out,"multiplayer-lobby-mobile.png")});
 await host.locator("#mp-leave").click();await host.locator("#mp-entry").waitFor({state:"visible"});
 await waitText(guest,"#mp-count","1 / 2");await waitText(guest,"#mp-members","Gospodarz · Ty");checks.push("host transfer");
 await guest.locator("#mp-leave").click();await guest.locator("#mp-entry").waitFor({state:"visible"});
 await host.locator("#mp-name").fill("Tajna twierdza");await host.locator("#mp-private").check();await host.locator("#mp-create button").click();await host.locator("#mp-lobby").waitFor({state:"visible"});
 const privateCode=(await host.locator("#mp-room-code").textContent()).trim();
 await guest.locator("#mp-refresh").click();await guest.waitForTimeout(2800);assert.equal(await guest.locator('[data-room-code="'+privateCode+'"]').count(),0);
 await guest.locator("#mp-code").fill(privateCode.toLowerCase());await guest.locator("#mp-join button").click();await guest.locator("#mp-lobby").waitFor({state:"visible"});await waitText(guest,"#mp-room-visibility","PRYWATNY POKÓJ");checks.push("private hidden and code join");
 await host.locator("#mp-leave").click();await guest.locator("#mp-leave").click();await guest.locator("#mp-back").click();
 await guest.locator("#start-home").waitFor({state:"visible"});checks.push("leave and back");
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,checks,errors}));
 await writeFile(resolve(out,"multiplayer-report.json"),JSON.stringify({ok:true,checks,errors},null,2));
}catch(error){console.error(error);console.log(JSON.stringify({ok:false,checks,errors}));await writeFile(resolve(out,"multiplayer-report.json"),JSON.stringify({ok:false,checks,errors,error:String(error)},null,2));process.exitCode=1;}
finally{await browser.close();}
