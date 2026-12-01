import {createRequire} from "node:module";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {worldToCell} from "../src/engine/grid.ts";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {applySnapshotDelta} from "../src/networking/snapshot-delta.ts";
import {resolveFootprintPlacement} from "../src/engine/placement.ts";
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.DOMINIUM_URL||"http://127.0.0.1:4399/dominium/",out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-chat-tests");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const errors=[],checks=[];
async function open(width,height,nick){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1}),page=await context.newPage();
 const c={page,state:null};
 page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 page.on("websocket",socket=>socket.on("framereceived",({payload})=>{try{const data=JSON.parse(String(payload));if(data.kind==="welcome"||data.kind==="snapshot")c.state=data.match;else if(data.kind==="delta"&&c.state)c.state=applySnapshotDelta(c.state,data.delta);}catch{}}));
 await page.goto(base,{waitUntil:"domcontentloaded"});await page.locator("#multiplayer-button").click();await page.locator("#mp-nick").fill(nick);
 return c;
}
async function until(fn,timeout=20000){const start=Date.now();while(Date.now()-start<timeout){if(fn())return;await new Promise(r=>setTimeout(r,150));}throw Error("State condition not met");}
function own(c,type){return c.state.entities.find(e=>e.side===c.state.self&&e.type===type);}
async function clickWorld(c,x,y){
 const keep=own(c,"keep"),r=await c.page.locator("#map-viewport canvas").first().boundingBox();const px=r.x+r.width/2+(x-keep.x),py=r.y+r.height/2+(y-keep.y);
 assert.ok(px>=r.x&&px<r.x+r.width&&py>=r.y&&py<r.y+r.height,"target outside canvas");
 await c.page.mouse.click(px,py);
}
try{
 const a=await open(1440,900,"Host PvP"),b=await open(390,844,"Gość PvP");
 await a.page.locator("#mp-name").fill("Test meczu");await a.page.locator("#mp-private").check();await a.page.locator("#mp-create button").click();
 await a.page.locator("#mp-lobby").waitFor({state:"visible"});const code=(await a.page.locator("#mp-room-code").textContent()).trim();
 await b.page.locator("#mp-code").fill(code);await b.page.locator("#mp-join button").click();await b.page.locator("#mp-lobby").waitFor({state:"visible"});
 await a.page.locator("#mp-ready").click();await b.page.locator("#mp-ready").click();await a.page.locator("#mp-start-match").click({timeout:20000});
 await a.page.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:20000});await b.page.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:20000});
 await until(()=>a.state&&b.state);await a.page.keyboard.down("v");assert.notEqual(a.state.self,b.state.self);checks.push("both clients enter shared match");
 await a.page.screenshot({path:resolve(out,"match-desktop.png")});await b.page.screenshot({path:resolve(out,"match-mobile.png")});
 const barracks=own(a,"barracks"),before=a.state.entities.filter(e=>e.side===0&&e.type==="archers").length;
 await clickWorld(a,barracks.x,barracks.y);await a.page.locator("[data-net-recruit=archers]").click();
 await until(()=>b.state.entities.filter(e=>e.side===0&&e.type==="archers").length===before+1);checks.push("recruitment visible to opponent");
 const keep=own(a,"keep"),grid=createScenarioGrid();
 for(const e of a.state.entities.filter(e=>e.kind==="building")){const col=Math.floor((e.x-e.size*12.5)/25),row=Math.floor((e.y-e.size*12.5)/25);for(let y=row;y<row+e.size;y++)for(let x=col;x<col+e.size;x++){const t=grid.tiles[y*grid.columns+x];if(t){t.walkable=false;t.structureId=e.id;}}}
 let location;
 for(let dy=-225;dy<=225&&!location;dy+=25)for(let dx=-250;dx<=250&&!location;dx+=25){
  const t=worldToCell(grid,{x:keep.x+dx,y:keep.y+dy});if(!t)continue;
  const fp=resolveFootprintPlacement(grid,t.col,t.row,{width:2,height:2});
  if(fp&&!a.state.entities.some(e=>e.kind==="unit"&&fp.cells.some(c=>c.col===Math.floor(e.x/25)&&c.row===Math.floor(e.y/25))))location={x:(t.col+.5)*25,y:(t.row+.5)*25};
 }
 assert.ok(location);const homes=a.state.entities.filter(e=>e.side===0&&e.type==="hovel").length;
 await a.page.locator("[data-category=town]").click();for(let i=0;i<20&&!await a.page.locator("[data-build-id=hovel]").count();i++){await a.page.locator("#build-next").click();}await a.page.locator("[data-build-id=hovel]").click();await clickWorld(a,location.x,location.y);
 await until(()=>b.state.entities.filter(e=>e.side===0&&e.type==="hovel").length===homes+1);checks.push("building and resource isolation");
 // A desktop player issues a real canvas movement order; the mobile peer observes it.
 const unit=own(a,"spearmen"),initial={x:unit.x,y:unit.y},beforeTick=a.state.tick;
 await clickWorld(a,unit.x,unit.y);
 const target=a.state.entities.find(e=>e.side===0&&e.type==="keep");
 let dest;
 for(let dx=125;dx<=250&&!dest;dx+=25)for(let dy=50;dy<=150&&!dest;dy+=25){const t=worldToCell(grid,{x:target.x+dx,y:target.y+dy});if(t?.walkable&&!a.state.entities.some(e=>Math.hypot(e.x-(target.x+dx),e.y-(target.y+dy))<30))dest={x:target.x+dx,y:target.y+dy};}
 assert.ok(dest);await clickWorld(a,dest.x,dest.y);
 await until(()=>b.state.tick>beforeTick&&b.state.entities.some(e=>e.id===unit.id&&Math.hypot(e.x-initial.x,e.y-initial.y)>20));checks.push("movement replicated");
 await b.page.locator("[data-mobile-panel=manage]").click();await b.page.locator("#options-button").click();b.page.once("dialog",d=>d.accept());await b.page.locator("[data-dialog-action=menu]").click();
 await a.page.locator("#dialog-overlay").waitFor({state:"visible",timeout:15000});assert.equal(await a.page.locator("#dialog-title").textContent(),"ZWYCIĘSTWO");checks.push("surrender victory");
 await a.page.keyboard.up("v");await a.page.locator("[data-dialog-action=menu]").click();await a.page.locator("#start-home").waitFor({state:"visible"});checks.push("return to lobby");
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,checks,errors}));await writeFile(resolve(out,"match-report.json"),JSON.stringify({ok:true,checks,errors},null,2));
}catch(e){console.error(e);console.log(JSON.stringify({ok:false,checks,errors}));await writeFile(resolve(out,"match-report.json"),JSON.stringify({ok:false,checks,errors,error:String(e)},null,2));process.exitCode=1;}
finally{await browser.close();}
