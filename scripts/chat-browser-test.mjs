import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.DOMINIUM_URL||"http://127.0.0.1:4175/dominium/";
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-chat-tests");
const scenario=process.argv[2]||"smoke";
if(!["smoke","catalog"].includes(scenario))throw Error("Usage: chat-browser-test.sh [smoke|catalog]");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const results=[];
try{
 for(const [width,height] of [[1920,1080],[1440,900],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});
  const page=await context.newPage(), errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  const result={width,height,errors,scenario};
  try{
   await page.goto(base,{waitUntil:"domcontentloaded",timeout:30000});
   await page.locator("#demo-maps-button").click({timeout:20000});
   await page.locator('[data-demo-map="0"]').click({timeout:20000});
   await page.locator("#map-viewport canvas").first().waitFor({state:"visible",timeout:60000});
   await page.locator("#mode-label").waitFor({state:"visible",timeout:30000});
   await page.screenshot({path:resolve(out,width+"-game.png"),timeout:30000});
   result.loaded=true;
   if(scenario==="catalog"){
    if(width<761){
      const button=page.locator('button[data-mobile-panel="build"], button[data-mobile-panel-button="build"], button[data-mobile-target="build"], #mobile-build-button, #mobile-build').first();
      if(await button.count()&&await button.isVisible())await button.click();
    }
    const ids=new Set(), failures=[], overflows=[];
    for(const category of ["castle","industry","agriculture","town","weapons","food"]){
     const tab=page.locator('[data-category="'+category+'"]');
     if(!await tab.isVisible()){failures.push("hidden category "+category);continue;}
     await tab.evaluate(b=>b.click());
     for(let i=0;i<60;i++){
      const items=await page.locator("[data-build-id]").evaluateAll(bs=>bs.map(b=>b.dataset.buildId));
      if(!items.length){failures.push("empty category "+category);break;}
      const dim=await page.locator("#context-content").evaluate(e=>({h:e.clientHeight,sh:e.scrollHeight,w:e.clientWidth,sw:e.scrollWidth}));
      if(dim.sh>dim.h+2||dim.sw>dim.w+2)overflows.push({category,page:i,...dim});
      for(const id of items)ids.add(id);
      // Exercise one representative item on each page through real UI events.
      await page.locator('[data-build-id="'+items[0]+'"]').evaluate(b=>b.click());
      if(!(await page.locator("#mode-label").textContent()).includes("BUDOWANIE"))failures.push(items[0]);
      const next=page.locator("#build-next");
      if(!await next.isVisible()||await next.isDisabled())break;
      await next.evaluate(b=>b.click());
     }
    }
    result.catalogCount=ids.size;result.failures=failures;result.overflows=overflows;
    await page.screenshot({path:resolve(out,width+"-catalog.png"),timeout:30000});
   }
  }catch(e){result.failure=String(e);try{await page.screenshot({path:resolve(out,width+"-failure.png"),timeout:10000});}catch{}}
  finally{await context.close();}
  results.push(result);console.log(JSON.stringify(result));
 }
}finally{await browser.close();}
await writeFile(resolve(out,"report.json"),JSON.stringify(results,null,2));
if(results.some(r=>r.failure||r.errors.length||r.failures?.length||r.overflows?.length||(scenario==="catalog"&&r.catalogCount!==56)))process.exitCode=1;
