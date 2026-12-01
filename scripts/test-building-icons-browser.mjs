import {createRequire} from "node:module";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {BUILD_CATEGORIES} from "../src/engine/build-catalog.ts";
import {RESOURCE_ICONS,UNIT_ICONS,HUD_ICONS} from "../src/ui/hud-icons.ts";
import {BUILDING_ICON_PATHS} from "../src/ui/building-icons.ts";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||"playwright");
const out=resolve(process.env.DOMINIUM_TEST_OUTPUT||"/tmp/dominium-icon-audit");
const port=Number(process.env.DOMINIUM_TEST_PORT||4402),base="http://127.0.0.1:"+port+"/dominium/";
await mkdir(out,{recursive:true});
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:"ignore"});
let browser;
try{
 for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,150));}
 browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const page=await browser.newPage({viewport:{width:980,height:1120},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 await page.goto(base,{waitUntil:"networkidle"});
 const report=await page.evaluate(async({categories,paths,resources,units,hud})=>{
  const {createActionIcon}=await import("/dominium/src/ui/action-icons.ts");
  document.body.replaceChildren();document.body.style.cssText="margin:0;padding:16px;background:#141711;color:#f0d496;font:13px system-ui;overflow:auto";
  const gallery=document.createElement("main");gallery.style.cssText="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;max-width:950px";document.body.append(gallery);
  const items=categories.flatMap(c=>c.items.map(i=>({id:i.id,name:i.name,category:c.id})));
  for(const id of ["keep","moat","stockpile-module","granary-module","armory-module"])items.push({id,name:id,category:"castle"});
  for(const [prefix,registry] of [["res:",resources],["",units],["ui:",hud]])for(const id of Object.keys(registry))items.push({id:prefix+id,name:id,category:"castle"});
  const failures=[],raster=new Map(),sizes=[16,24,32,40,48];
  for(const item of items){
   const tile=document.createElement("div");tile.style.cssText="background:#22271f;border:1px solid #625841;border-radius:4px;padding:4px;text-align:center;min-height:77px";
   const svg=createActionIcon(item.id,item.category);svg.style.cssText="width:40px;height:40px;display:block;margin:0 auto 4px;stroke-width:1.55";tile.append(svg);
   const name=document.createElement("div");name.textContent=item.name.replace(/ \([^)]*\)$/,"");tile.append(name);gallery.append(tile);
   const path=svg.querySelector("path"),box=path.getBBox();
   if(!path.getTotalLength()||box.width<8||box.height<8||box.x<0||box.y<0||box.x+box.width>24.01||box.y+box.height>24.01)failures.push({id:item.id,kind:"geometry",bounds:[box.x,box.y,box.width,box.height]});
   for(const size of sizes){
    const c=document.createElement("canvas");c.width=c.height=size;const ctx=c.getContext("2d");ctx.scale(size/24,size/24);ctx.strokeStyle="#fff";ctx.lineWidth=1.55;ctx.lineCap="round";ctx.lineJoin="round";ctx.stroke(new Path2D(path.getAttribute("d")));
    const pixels=ctx.getImageData(0,0,size,size).data;let painted=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>80)painted++;
    if(painted<Math.min(20,size*size*.04))failures.push({id:item.id,kind:"blank",size});
    const key=size+":"+c.toDataURL();if(raster.has(key))failures.push({id:item.id,kind:"identical-raster",other:raster.get(key),size});else raster.set(key,item.id);
   }
  }
  return {count:items.length,registryCount:Object.keys(paths).length,rasterChecks:raster.size,failures};
 },{categories:BUILD_CATEGORIES,paths:BUILDING_ICON_PATHS,resources:RESOURCE_ICONS,units:UNIT_ICONS,hud:HUD_ICONS});
 await page.screenshot({path:resolve(out,"building-icon-gallery.png"),fullPage:true});
 const result={...report,errors};await writeFile(resolve(out,"report.json"),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 assert.equal(report.count,61+Object.keys(RESOURCE_ICONS).length+Object.keys(UNIT_ICONS).length+Object.keys(HUD_ICONS).length);assert.equal(report.rasterChecks,report.count*5);assert.deepEqual(report.failures,[]);assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}
