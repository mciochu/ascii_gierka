import {createRequire} from "node:module";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {MATCH_BUILDINGS,canonicalBuildingId,createMatchStock} from "../src/engine/game-definitions.ts";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";
import {PRODUCTION_RECIPES,RESOURCE_DEFINITIONS} from "../src/engine/economy-rules.ts";
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-inspector-test"),port=Number(process.env.DOMINIUM_TEST_PORT||4401),base="http://127.0.0.1:"+port+"/dominium/";
await mkdir(out,{recursive:true});
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"ignore"});
let browser;
const results=[];
const types=[...BUILD_CATEGORIES.flatMap(c=>c.items.map(i=>({id:i.id,type:i.id==="crenellations"?"wall-high":canonicalBuildingId(i.id),name:i.name}))),...["keep","moat","stockpile-module","granary-module","armory-module"].map(type=>({id:type,type,name:MATCH_BUILDINGS[type].name}))];
function fixture(item,poor=false){
 const rule=MATCH_BUILDINGS[item.type],id="e1",hp=Math.floor(rule.hp*.75),stock=createMatchStock();
 for(const r of Object.keys(stock))stock[r]=poor?0:100;
 const entity={id,side:0,kind:"building",type:item.type,x:1000,y:1000,hp,maxHp:rule.hp,size:rule.size,width:rule.width,height:rule.height,workers:rule.production?PRODUCTION_RECIPES[rule.production].workers:0,waiting:"Transport produktu",progress:5,gateOpen:item.type.startsWith("gate-")||item.type==="drawbridge"?true:undefined,crenellated:item.id==="crenellations",specialStock:2,storageParentId:item.type.endsWith("-module")?"e2":undefined};
 const site=rule.production||["inn","ox-tether","chapel","church","cathedral","well","water-pot","apothecary"].includes(item.type)?{id,enabled:true,x:1000,y:1000,workers:entity.workers,requiredWorkers:entity.workers||1,progress:5,waiting:"Pracownik nie ma drożnej trasy powrotnej",productionType:rule.production,inputBuffer:rule.production&&PRODUCTION_RECIPES[rule.production].input?{[PRODUCTION_RECIPES[rule.production].input.resource]:1}:item.type==="inn"?{beer:1}:{},pendingOutputs:rule.production?[PRODUCTION_RECIPES[rule.production].output]:[]}:undefined;
 const storage=rule.storage?{id,capacitySlots:100,usedSlots:60,inventory:Object.fromEntries(Object.entries(RESOURCE_DEFINITIONS).filter(([,r])=>r.storage===rule.storage).map(([id])=>[id,20]))}:undefined;
 const view={self:0,tick:0,elapsed:0,phase:"playing",winner:null,paused:false,reason:"",entities:[entity],civilians:[],players:[{side:0,nick:"Test",stock,population:poor?0:30,housing:40,employed:10,connected:true,popularity:80,month:1,economy:{tax:"none",ration:1,marketOrders:{wood:{buy:12,sell:100}},worksites:site?[site]:[],storages:storage?[storage]:[]}}]};
 return {view,selection:{id,kind:"building",team:"player",name:item.name,structureType:item.type,health:hp,maxHealth:rule.hp,x:1000,y:1000,fortificationKind:item.type.startsWith("wall-")?item.type:undefined}};
}
try{
 for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 for(const [width,height] of [[2560,1440],[1920,1080],[1440,900],[1366,768],[1280,720],[768,1024],[390,844],[360,800],[844,390],[800,360]]){
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1}),page=await ctx.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await page.goto(base,{waitUntil:"networkidle",timeout:60000});
  await page.evaluate(async()=>{
   window.inspector=(await import("/dominium/src/ui/session-inspector.ts")).renderSessionInspector;
   document.querySelector("#start-menu").hidden=true;document.querySelector("#app").hidden=false;
   const hud=document.querySelector("#hud");hud.classList.remove("mobile-sheet-closed");hud.dataset.mobilePanel="selected";
   const panel=document.querySelector("#context-content");panel.className="context-content orders-inspector";document.querySelector("#context-title").textContent="Test panelu";
   window.commands=[];window.confirm=()=>true;
  });
  const result={width,height,types:0,pages:0,actions:0,disabled:0,errors,failures:[]};
  for(const item of types){
   const f=fixture(item);
   const report=await page.evaluate(({item,f})=>{
    const panel=document.querySelector("#context-content");document.querySelector("#context-title").textContent=item.name;
    const fake={...f.selection,id:f.selection.id+"-"+item.id},view=structuredClone(f.view);view.entities[0].id=fake.id;
    for(const s of [...view.players[0].economy.worksites,...view.players[0].economy.storages])s.id=fake.id;
    window.commands=[];window.inspector(panel,[fake],view,c=>window.commands.push(c),()=>{});
    const failures=[];let pages=0,actions=0;
    function inspect(label){
     pages++;
     for(const el of panel.querySelectorAll("[data-icon-missing]"))failures.push({item:item.id,label,kind:"missing-icon",id:el.dataset.iconMissing});
     for(const el of panel.querySelectorAll(".order-grid button"))if(!el.querySelector("svg[data-icon-id]"))failures.push({item:item.id,label,kind:"no-action-svg"});
     const bounds=panel.getBoundingClientRect();
     if(panel.scrollHeight>panel.clientHeight+2||panel.scrollWidth>panel.clientWidth+2)failures.push({item:item.id,label,kind:"overflow",h:panel.clientHeight,sh:panel.scrollHeight,w:panel.clientWidth,sw:panel.scrollWidth});
     for(const el of panel.querySelectorAll("button,input,select,.session-detail-grid>div,.order-summary")){
      if(!el.getClientRects().length)continue;const r=el.getBoundingClientRect();
      if(r.left<bounds.left-2||r.right>bounds.right+2||r.top<bounds.top-2||r.bottom>bounds.bottom+2)failures.push({item:item.id,label,kind:"outside",text:el.textContent?.slice(0,40),rect:[r.x,r.y,r.width,r.height],bounds:[bounds.x,bounds.y,bounds.width,bounds.height]});
      if(el.matches("button")&&r.width<24)failures.push({item:item.id,label,kind:"small-button",text:el.textContent});
      if(el.matches(".session-detail-grid>div,.order-grid button")&&(el.scrollHeight>el.clientHeight+2||el.scrollWidth>el.clientWidth+2))failures.push({item:item.id,label,kind:"clipped-content",text:el.textContent});
     }
    }
    function cycle(tab){
     for(let i=0;i<30;i++){
      inspect(tab+"-"+i);
      if(tab==="actions")for(const b of panel.querySelectorAll(".order-grid button")){if(b.disabled)continue;const before=window.commands.length;b.click();if(window.commands.length!==before+1)failures.push({item:item.id,kind:"action-no-command",action:b.title});else if(window.commands.at(-1).building!==fake.id)failures.push({item:item.id,kind:"wrong-building",action:b.title});actions++;}
      const next=panel.querySelector('[aria-label="Następna strona"]');if(!next||next.disabled)break;next.click();
     }
    }
    const toggle=()=>panel.querySelector(".session-detail-toggle");
    if(toggle()?.getAttribute("aria-pressed")==="true")toggle().click();
    cycle("actions");if(toggle()&&!toggle().hidden){toggle().click();cycle("details");}
    if(item.type==="market"){toggle().click();const buy=panel.querySelector('[aria-label="Kup do"]'),sell=panel.querySelector('[aria-label="Sprzedaj ponad"]');buy.value="15";sell.value="120";panel.querySelector(".session-market-thresholds button").click();const last=window.commands.at(-1);if(last?.type!=="set-market-order"||last.buy!==15||last.sell!==120)failures.push({item:item.id,kind:"market-order"});else actions++;}
    return {pages,actions,failures};
   },{item,f});
   result.types++;result.pages+=report.pages;result.actions+=report.actions;result.failures.push(...report.failures);
   if(width===360||["barracks","market","stockpile","bowyer","tower-round","inn"].includes(item.id)){
    await page.locator(".context-panel").screenshot({path:resolve(out,width+"-"+item.id+".png"),timeout:15000});
    const toggle=page.locator(".session-detail-toggle");if(await toggle.getAttribute("aria-pressed")==="true")await toggle.click();const prev=page.locator('.session-action-pager [aria-label="Poprzednia strona"]');while(await prev.count()&&await prev.isEnabled())await prev.click();
    await page.locator(".context-panel").screenshot({path:resolve(out,width+"-"+item.id+"-actions.png"),timeout:15000});
   }
   const poor=fixture(item,true);
   const disabled=await page.evaluate(({item,f})=>{
    const panel=document.querySelector("#context-content");const fake={...f.selection,id:"poor-"+item.id},view=structuredClone(f.view);view.entities[0].id=fake.id;
    for(const s of [...view.players[0].economy.worksites,...view.players[0].economy.storages])s.id=fake.id;
    window.inspector(panel,[fake],view,()=>{},()=>{});
    let disabled=0;const failures=[];for(let i=0;i<30;i++){if(panel.scrollHeight>panel.clientHeight+2||panel.scrollWidth>panel.clientWidth+2)failures.push({item:item.id,kind:"disabled-overflow",h:panel.clientHeight,sh:panel.scrollHeight});for(const b of panel.querySelectorAll(".order-grid button:disabled")){disabled++;if(!b.title.includes(" · ")||!b.querySelector(".session-action-reason"))failures.push({item:item.id,kind:"disabled-without-reason",text:b.textContent});}const next=panel.querySelector('[aria-label="Następna strona"]');if(!next||next.disabled)break;next.click();}return {disabled,failures};
   },{item,f:poor});result.disabled+=disabled.disabled;result.failures.push(...disabled.failures);
  }
  await ctx.close();results.push(result);console.log(JSON.stringify({...result,failures:result.failures.slice(0,8),failureCount:result.failures.length}));
 }
}finally{await browser?.close();server.kill();await writeFile(resolve(out,"report.json"),JSON.stringify(results,null,2));}
assert.equal(results.length,10);assert.ok(results.every(r=>r.types===types.length&&!r.failures.length&&!r.errors.length),"Inspector matrix failed; see report.json");
