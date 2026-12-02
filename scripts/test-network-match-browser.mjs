import {createRequire} from "node:module";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {worldToCell} from "../src/engine/grid.ts";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {createGameSession} from "../src/engine/game-session.mjs";
import {applySnapshotDelta} from "../src/networking/snapshot-delta.ts";
import {resolveFootprintPlacement} from "../src/engine/placement.ts";
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.DOMINIUM_URL||"http://127.0.0.1:4399/dominium/",out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-chat-tests");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const errors=[],checks=[];
const controlsOnly=process.env.DOMINIUM_MATCH_CONTROLS_ONLY==="1";
async function newContext(width,height,touch=false){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
 if(process.env.DOMINIUM_HEADLESS_FPS)await context.addInitScript(fps=>{
  window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),1000/fps);
  window.cancelAnimationFrame=window.clearTimeout;
 },Number(process.env.DOMINIUM_HEADLESS_FPS));
 if(process.env.DOMINIUM_OFFLINE_FONTS==="1"){
  await context.route("https://fonts.googleapis.com/**",route=>route.fulfill({contentType:"text/css",body:""}));
 }
 return context;
}
async function open(width,height,nick){
 const touch=width<500,context=await newContext(width,height,touch),page=await context.newPage();
 const c={page,state:null,touch,sent:[],rejections:[],messages:[]};
 page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 page.on("websocket",socket=>{
  socket.on("framesent",({payload})=>{try{const data=JSON.parse(String(payload));if(data.kind==="command")c.sent.push(data.command);}catch{}});
  socket.on("framereceived",({payload})=>{try{const data=JSON.parse(String(payload));if(data.kind==="welcome"||data.kind==="snapshot")c.state=data.match;else if(data.kind==="delta"&&c.state)c.state=applySnapshotDelta(c.state,data.delta);else if(data.kind==="ack"&&!data.ok)c.rejections.push(data.message);else if(data.kind==="chat")c.messages.push(data);}catch{}});
 });
 await page.goto(base,{waitUntil:"domcontentloaded"});
 if(nick==="Host PvP"){await page.locator("#demo-maps-button").click();await page.locator("#session-mode").selectOption("remote");await page.locator("#local-ai").selectOption("0");await page.locator("[data-demo-map=\"0\"]").click();assert.equal(await page.locator("#mp-map").inputValue(),"frontier-balanced");assert.equal(await page.locator("#mp-size").inputValue(),"200");assert.equal(await page.locator("#mp-ai").inputValue(),"0");}else await page.locator("#multiplayer-button").click();
 await page.locator("#mp-nick").fill(nick);
 return c;
}
async function until(fn,timeout=20000){const start=Date.now();while(Date.now()-start<timeout){if(fn())return;await new Promise(r=>setTimeout(r,150));}throw Error("State condition not met");}
function own(c,type){return c.state.entities.find(e=>e.side===c.state.self&&e.type===type);}
async function clickWorld(c,x,y,button="left"){
 const keep=own(c,"keep"),r=await c.page.locator("#map-viewport canvas").first().boundingBox();
 const zoom=Number((await c.page.locator("#zoom-label").textContent()).replace("%",""))/100;
 const px=r.x+r.width/2+(x-keep.x)*zoom,py=r.y+r.height/2+(y-keep.y)*zoom;
 assert.ok(px>=r.x&&px<r.x+r.width&&py>=r.y&&py<r.y+r.height,"target outside canvas");
 if(c.touch)await c.page.touchscreen.tap(Math.round(px),Math.round(py));
 else if(button==="right"){
  const cdp=await c.page.context().newCDPSession(c.page),timestamp=Date.now()/1000;
  const event={x:px,y:py,button:"right",clickCount:1};
  await cdp.send("Input.dispatchMouseEvent",{...event,type:"mousePressed",buttons:2,timestamp});
  await cdp.send("Input.dispatchMouseEvent",{...event,type:"mouseReleased",buttons:0,timestamp:timestamp+.035});
  await cdp.detach();
 }else await c.page.mouse.click(px,py,{button});
}
try{
 // Actual local browser uses the same inspector and world coordinates as the online match.
 if(!controlsOnly){
 const localContext=await newContext(1440,900),localPage=await localContext.newPage();
 localPage.on("pageerror",e=>errors.push(e.message));localPage.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 await localPage.goto(base,{waitUntil:"domcontentloaded"});await localPage.locator("#demo-maps-button").click();await localPage.locator("#local-ai").selectOption("0");await localPage.locator('[data-demo-map="0"]').click();
 await localPage.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:60000});
 const local={page:localPage,state:createGameSession([{id:"local",nick:"Ty"}],0,{scenario:{id:"frontier-balanced",size:200,participants:1}}).snapshot(0)};
 await localPage.keyboard.down("v");const localBarracks=own(local,"barracks"),readGold=async()=>Number((await localPage.locator("#gold-value").textContent()).replace(/\s/g,""));
 const initialGold=await readGold();await clickWorld(local,localBarracks.x,localBarracks.y);await localPage.locator("[data-net-recruit=archers]").click();
 await localPage.waitForFunction(g=>Number(document.querySelector("#gold-value").textContent.replace(/\s/g,""))===g-12,initialGold);
 await localPage.locator("#options-button").click();await localPage.locator("[data-dialog-action=save]").click();await localPage.locator("#dialog-overlay").waitFor({state:"hidden"});
 const savedGold=await readGold();await localPage.locator("[data-net-recruit=archers]").click();
 await localPage.waitForFunction(g=>Number(document.querySelector("#gold-value").textContent.replace(/\s/g,""))===g-12,savedGold);
 await localPage.locator("#options-button").click();await localPage.locator("[data-dialog-action=load]").click();await localPage.locator("#dialog-overlay").waitFor({state:"hidden"});assert.equal(await readGold(),savedGold);
 if(process.env.DOMINIUM_MATCH_SCREENSHOTS==="1")await localPage.screenshot({path:resolve(out,"shared-local.png")});
 await localPage.keyboard.up("v");await localContext.close();checks.push("local shared recruitment and checkpoint save/load");
 }
 const a=await open(1366,768,"Host PvP"),b=await open(390,844,"Gość PvP");
 await a.page.locator("#mp-name").fill("Test meczu");await a.page.locator("#mp-private").check();await a.page.locator("#mp-create button").click();
 await a.page.locator("#mp-lobby").waitFor({state:"visible"});const code=(await a.page.locator("#mp-room-code").textContent()).trim();
 await b.page.locator("#mp-code").fill(code);await b.page.locator("#mp-join button").click();await b.page.locator("#mp-lobby").waitFor({state:"visible"});
 await a.page.locator("#mp-ready").click();await b.page.locator("#mp-ready").click();await a.page.locator("#mp-start-match").click({timeout:20000});
 await a.page.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:90000});await b.page.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:90000});
 await until(()=>a.state&&b.state);await a.page.keyboard.down("v");assert.notEqual(a.state.self,b.state.self);checks.push("both clients enter shared match");
 if(process.env.DOMINIUM_MATCH_SCREENSHOTS==="1"){
  await a.page.screenshot({path:resolve(out,"match-desktop.png")});await b.page.screenshot({path:resolve(out,"match-mobile.png")});
 }
 if(!controlsOnly){
  const barracks=own(a,"barracks"),before=a.state.entities.filter(e=>e.side===0&&e.type==="archers").length;
  await clickWorld(a,barracks.x,barracks.y);await a.page.locator("[data-net-recruit=archers]").click();
  await until(()=>b.state.entities.filter(e=>e.side===0&&e.type==="archers").length===before+1);checks.push("recruitment visible to opponent");
 }
 const keep=own(a,"keep"),grid=createScenarioGrid();
 for(const e of a.state.entities.filter(e=>e.kind==="building")){const col=Math.floor((e.x-e.size*12.5)/25),row=Math.floor((e.y-e.size*12.5)/25);for(let y=row;y<row+e.size;y++)for(let x=col;x<col+e.size;x++){const t=grid.tiles[y*grid.columns+x];if(t){t.walkable=false;t.structureId=e.id;}}}
 if(!controlsOnly){
 let location;
 for(let dy=-225;dy<=225&&!location;dy+=25)for(let dx=-250;dx<=250&&!location;dx+=25){
  const t=worldToCell(grid,{x:keep.x+dx,y:keep.y+dy});if(!t)continue;
  const fp=resolveFootprintPlacement(grid,t.col,t.row,{width:2,height:2});
  if(fp&&!a.state.entities.some(e=>e.kind==="unit"&&fp.cells.some(c=>c.col===Math.floor(e.x/25)&&c.row===Math.floor(e.y/25))))location={x:(t.col+.5)*25,y:(t.row+.5)*25};
 }
 assert.ok(location);const homes=a.state.entities.filter(e=>e.side===0&&e.type==="hovel").length;
 await a.page.locator("[data-category=town]").click();for(let i=0;i<20&&!await a.page.locator("[data-build-id=hovel]").count();i++){await a.page.locator("#build-next").click();}await a.page.locator("[data-build-id=hovel]").click({force:true});await clickWorld(a,location.x,location.y);
 await until(()=>b.state.entities.filter(e=>e.side===0&&e.type==="hovel").length===homes+1);checks.push("building and resource isolation");
 }
 // A desktop player issues a real canvas movement order; the mobile peer observes it.
 await a.page.locator("#options-button").click();
 await a.page.locator('[data-input-setting="profile"]').selectOption("modern");
 await a.page.locator("#dialog-close").click();
 if(!await a.page.locator("body").evaluate(el=>el.classList.contains("map-flattened")))await a.page.locator("#flatten-camera").click();
 await a.page.locator("#reset-camera").click();
 const unit=own(a,"spearmen"),beforeTick=a.state.tick,positions=new Map(a.state.entities.map(e=>[e.id,e]));
 await clickWorld(a,unit.x,unit.y);
 assert.equal(await a.page.locator("#selected-count").textContent(),"1","mouse selected one unit");
 const target=a.state.entities.find(e=>e.side===0&&e.type==="keep");
 let dest;
 for(let dx=125;dx<=250&&!dest;dx+=25)for(let dy=50;dy<=150&&!dest;dy+=25){const t=worldToCell(grid,{x:target.x+dx,y:target.y+dy});if(t?.walkable&&!a.state.entities.some(e=>Math.hypot(e.x-(target.x+dx),e.y-(target.y+dy))<30))dest={x:target.x+dx,y:target.y+dy};}
 assert.ok(dest);await clickWorld(a,dest.x,dest.y,"right");
 await until(()=>a.sent.some(c=>c.type==="move")).catch(async()=>{throw Error("No modern mouse move sent: "+await a.page.locator("#status-message").textContent());});
 const sent=a.sent.find(c=>c.type==="move"),initial=positions.get(sent.ids[0]);
 assert.ok(initial,"mouse order refers to an existing unit");
 await until(()=>b.state.tick>beforeTick&&b.state.entities.some(e=>e.id===initial.id&&Math.hypot(e.x-initial.x,e.y-initial.y)>20))
  .catch(async()=>{throw Error("Move not replicated: "+JSON.stringify({sent,rejections:a.rejections,status:await a.page.locator("#status-message").textContent()}));});
 checks.push("modern mouse movement replicated");
 await b.page.locator("#flatten-camera").tap({force:true});await b.page.locator("#reset-camera").tap({force:true});
 const mobileKeep=own(b,"keep"),mobileLord=own(b,"lord");
 await clickWorld(b,mobileLord.x,mobileLord.y);
 await b.page.waitForFunction(()=>document.querySelector("#selected-count").textContent==="1")
  .catch(async()=>{throw Error("Mobile roof selection failed: "+await b.page.locator("#status-message").textContent());});
 const mobileDest=[[-25,-180],[-50,-175],[0,-175],[25,-180],[-125,-100],[125,-100]]
  .map(([dx,dy])=>({x:mobileKeep.x+dx,y:mobileKeep.y+dy}))
  .find(p=>worldToCell(grid,p)?.walkable&&!b.state.entities.some(e=>Math.hypot(e.x-p.x,e.y-p.y)<45));
 assert.ok(mobileDest,"mobile movement target");
 await clickWorld(b,mobileDest.x,mobileDest.y);
 await until(()=>b.state.entities.some(e=>e.id===mobileLord.id&&e.waypoints?.length))
  .catch(async()=>{throw Error("Mobile move was not acknowledged: "+JSON.stringify({sent:b.sent,rejections:b.rejections,status:await b.page.locator("#status-message").textContent()}));});
 await until(()=>a.state.entities.some(e=>e.id===mobileLord.id&&Math.hypot(e.x-mobileLord.x,e.y-mobileLord.y)>20));
 checks.push("mobile touch selection and movement replicated to desktop");
 await a.page.keyboard.press("Enter");
 await a.page.locator("#match-chat-form input").fill("Test rozmowy");
 await a.page.locator("#match-chat-form input").press("Enter");
 await until(()=>b.messages.some(m=>m.text==="Test rozmowy"&&m.author==="Host PvP"));
 checks.push("desktop Enter sends a chat message to the mobile session");
 if(!controlsOnly){
 await b.page.bringToFront();
 await b.page.locator("[data-mobile-panel=manage]").tap({force:true});
 await b.page.locator("#chat-button").tap({force:true});
 await b.page.locator("#match-chat-log").getByText("Test rozmowy",{exact:false}).waitFor();
 await b.page.locator("#dialog-close").tap({force:true});
 await a.page.keyboard.press("Escape");
 checks.push("desktop Enter and mobile match chat");
 await b.page.locator("#options-button").click();b.page.once("dialog",d=>d.accept());await b.page.locator("[data-dialog-action=menu]").click();
 await a.page.locator("#dialog-overlay").waitFor({state:"visible",timeout:15000});assert.equal(await a.page.locator("#dialog-title").textContent(),"ZWYCIĘSTWO");checks.push("surrender victory");
 await a.page.keyboard.up("v");await a.page.locator("[data-dialog-action=menu]").click();await a.page.locator("#start-home").waitFor({state:"visible"});checks.push("return to lobby");
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,checks,errors}));await writeFile(resolve(out,"match-report.json"),JSON.stringify({ok:true,checks,errors},null,2));
}catch(e){console.error(e);console.log(JSON.stringify({ok:false,checks,errors}));await writeFile(resolve(out,"match-report.json"),JSON.stringify({ok:false,checks,errors,error:String(e)},null,2));process.exitCode=1;}
finally{await browser.close();}
