import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.DOMINIUM_URL||"http://127.0.0.1:4175/dominium/";
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-chat-tests");
const scenario=process.argv[2]||"smoke";
if(!["smoke","catalog","controls"].includes(scenario))throw Error("Usage: chat-browser-test.sh [smoke|catalog|controls]");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const results=[];
try{
 const sizes=scenario==="controls"?[[1920,1080],[1366,768],[2560,1440],[360,800],[390,844],[412,915],[844,390],[1024,768]]:[[2560,1440],[1920,1080],[1440,900],[1366,768],[1280,720],[768,1024],[390,844],[360,800],[844,390],[800,360]];
 const selectedSizes=process.env.DOMINIUM_CONTROLS_WIDTHS?.split(",").map(Number);
 for(const [width,height] of sizes.filter(([width])=>!selectedSizes||selectedSizes.includes(width))){
  const touch=scenario==="controls"&&(width<=760||height===390);
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch});
  if(process.env.DOMINIUM_HEADLESS_FPS)await context.addInitScript(fps=>{
   window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),1000/fps);
   window.cancelAnimationFrame=window.clearTimeout;
  },Number(process.env.DOMINIUM_HEADLESS_FPS));
  if(process.env.DOMINIUM_OFFLINE_FONTS==="1")await context.route("https://fonts.googleapis.com/**",route=>route.fulfill({contentType:"text/css",body:""}));
  const page=await context.newPage(), errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  const result={width,height,errors,scenario};
  try{
   await page.goto(base,{waitUntil:"domcontentloaded",timeout:30000});
   await page.locator("#demo-maps-button").click({timeout:20000});
   await page.locator('[data-demo-map="0"]').click({timeout:20000});
   await page.locator("#app:not(.game-loading)").waitFor({state:"visible",timeout:60000});
   await page.locator("#map-viewport canvas").first().waitFor({state:"visible",timeout:60000});
   await page.locator("#mode-label").waitFor({state:"visible",timeout:30000});
   if(scenario!=="controls")await page.screenshot({path:resolve(out,width+"-game.png"),timeout:30000});
   result.loaded=true;
   if(scenario==="controls"){
    const canvas=page.locator("#map-viewport canvas").first(),r=await canvas.boundingBox();
    assert.ok(r.width>100&&r.height>80);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight));
    const x=Math.round(r.x+r.width*.5),y=Math.round(r.y+r.height*.46);
    if(touch){
     await page.locator("#mobile-dock").waitFor({state:"visible"});
     assert.ok(await page.locator(".map-tools button").evaluateAll(buttons=>buttons.every(button=>{
      const bounds=button.getBoundingClientRect();return bounds.width>=44&&bounds.height>=44&&bounds.right<=innerWidth+.5;
     })));
     const cdp=await context.newCDPSession(page);
     const send=(type,touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
     await send("touchStart",[{x,y,id:1}]);await send("touchMove",[{x:x+50,y,id:1}]);await send("touchEnd",[]);
     assert.equal(await page.locator("#selected-count").textContent(),"0");
     await send("touchStart",[{x:x-24,y,id:1},{x:x+24,y,id:2}]);
     await send("touchMove",[{x:x-56,y,id:1},{x:x+56,y,id:2}]);await send("touchEnd",[]);
     assert.equal(await page.locator("#selected-count").textContent(),"0");
    }else{
     await page.mouse.move(x,y);await page.mouse.down({button:"right"});
     await page.locator("#gesture-menu").waitFor({state:"visible"});
     await page.mouse.move(x,y-38);
     await page.waitForFunction(()=>document.querySelector(".map-compass b").style.transform==="rotate(90deg)");
     await page.mouse.up({button:"right"});
     await page.locator("#gesture-menu").waitFor({state:"hidden"});
     await page.locator("#options-button").click();
     await page.locator('[data-input-setting="profile"]').selectOption("modern");
     await page.locator("#dialog-close").click();
     assert.match(await page.locator("#map-hint").textContent(),/PPM: ROZKAZ/);
    }
    await page.locator("#flatten-camera").click();
    await page.waitForFunction(()=>document.body.classList.contains("map-flattened"));
    await page.locator("#rotate-camera").click();
    assert.match(await page.locator(".map-compass b").getAttribute("style"),/rotate/);
    if(touch&&width===390){
     await page.locator("#reset-camera").tap();
     const wood=Number((await page.locator("#wood-value").textContent()).replace(/\s/g,""));
     await page.locator('#mobile-dock [data-mobile-panel="build"]').tap();
     await page.locator('[data-category="town"]').tap();
     const hovel=page.locator('[data-build-id="hovel"]');
     for(let i=0;i<20&&!await hovel.count();i++)await page.locator("#build-next").tap();
     await hovel.tap({force:true});
     assert.equal(await page.locator("#confirm-touch-build").isVisible(),false);
     const map=await canvas.boundingBox();
     let valid=false;
     for(const dy of [-128,-177,-225,-90])for(const dx of [-130,-95,-50,0,50,95,130]){
      if(valid)break;
      const sx=Math.round(map.x+map.width/2+dx),sy=Math.round(map.y+map.height/2+dy);
      if(sy<map.y+12)continue;
      await page.touchscreen.tap(sx,sy);
      await page.waitForTimeout(100);
      valid=(await page.locator("#placement-reason").textContent()).includes("Można budować.");
     }
     assert.ok(valid,"valid touch placement");
     assert.equal(Number((await page.locator("#wood-value").textContent()).replace(/\s/g,"")),wood);
     await page.locator("#confirm-touch-build").tap();
     await page.waitForFunction(value=>Number(document.querySelector("#wood-value").textContent.replace(/\s/g,""))<value,wood);
     result.buildConfirmed=true;
    }
    result.input=touch?"touch-emulated":"mouse";
    if(width===390||width===1366){
     try{await page.screenshot({path:resolve(out,width+"-controls.png"),timeout:10000});result.screenshot=true;}
     catch{result.screenshot=false;}
    }
   }
   if(scenario==="catalog"){
    const report=await page.evaluate(()=>{
     const failures=[],overflows=[],ids=new Set(),panel=document.querySelector("#context-content"),dock=document.querySelector('#mobile-dock [data-mobile-panel="build"]');
     if(innerWidth<761&&dock?.getClientRects().length)dock.click();
     for(const category of ["castle","industry","agriculture","town","weapons","food"]){
      const tab=document.querySelector('[data-category="'+category+'"]');
      if(!tab?.getClientRects().length){failures.push("hidden category "+category);continue;}tab.click();
      for(let i=0;i<60;i++){
       const buttons=[...panel.querySelectorAll("[data-build-id]")];
       if(!buttons.length){failures.push("empty category "+category);break;}
       const dim=()=>({h:panel.clientHeight,sh:panel.scrollHeight,w:panel.clientWidth,sw:panel.scrollWidth});
       const check=placement=>{const d=dim();if(d.sh>d.h+2||d.sw>d.w+2)overflows.push({category,page:i,placement,...d});};
       check(false);
       for(const button of buttons){ids.add(button.dataset.buildId);if(!button.querySelector(".cost-strip")?.textContent?.trim())failures.push("missing price "+button.dataset.buildId);if(button.scrollHeight>button.clientHeight+2||button.scrollWidth>button.clientWidth+2)overflows.push({category,page:i,item:button.dataset.buildId,kind:"tile overflow"});}
       buttons[0].click();
       if(!document.querySelector("#mode-label").textContent.includes("BUDOWANIE"))failures.push(buttons[0].dataset.buildId);
       if(!panel.querySelector("#placement-cost")?.getClientRects().length)failures.push("no placement cost "+buttons[0].dataset.buildId);
       check(true);
       panel.querySelector(".placement-heading button")?.click();
       const next=document.querySelector("#build-next");
       if(!next?.getClientRects().length||next.disabled)break;next.click();
      }
     }
     return {catalogCount:ids.size,failures,overflows};
    });Object.assign(result,report);
    await page.screenshot({path:resolve(out,width+"-catalog.png"),timeout:30000});
   }
  }catch(e){result.failure=String(e);try{await page.screenshot({path:resolve(out,width+"-failure.png"),timeout:10000});}catch{}}
  finally{await context.close();}
  results.push(result);console.log(JSON.stringify(result));
 }
}finally{await browser.close();}
await writeFile(resolve(out,"report.json"),JSON.stringify(results,null,2));
if(results.some(r=>r.failure||r.errors.length||r.failures?.length||r.overflows?.length||(scenario==="catalog"&&r.catalogCount!==56)))process.exitCode=1;
