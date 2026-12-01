import "./style.css";
import "./menu.css";
import "./multiplayer/menu.css";
import { installMultiplayerMenu } from "./multiplayer/menu";
import { selectDemoMap, activeMap, type DemoMapId } from "./maps/active-map";
import { TERRAIN_RGB } from "./engine/minimap";
import { initializeMapOne, createMapOneGrid } from "./maps/map-01";

const menu=document.querySelector<HTMLElement>("#start-menu")!;
const app=document.querySelector<HTMLElement>("#app")!;
const home=document.querySelector<HTMLElement>("#start-home")!;
const maps=document.querySelector<HTMLElement>("#start-maps")!;
const status=document.querySelector<HTMLElement>("#start-status")!;
const openButton=document.querySelector<HTMLButtonElement>("#demo-maps-button")!;
const buttons=[...maps.querySelectorAll<HTMLButtonElement>("[data-demo-map]")];
installMultiplayerMenu();
let loading=false;
let previewReady=false;
async function preview():Promise<void>{
  if(previewReady)return;
  try{
    await initializeMapOne();
    const grid=createMapOneGrid(),canvas=document.querySelector<HTMLCanvasElement>("#demo-map-preview")!;
    const ctx=canvas.getContext("2d");if(!ctx)return;
    const palette=Object.fromEntries(Object.entries(TERRAIN_RGB).map(([name,rgb])=>[name,"rgb("+rgb.join(",")+")"]));
    ctx.clearRect(0,0,canvas.width,canvas.height);
    for(const t of grid.tiles){
      const x=canvas.width/2+(t.col-t.row)*canvas.width/(2*grid.columns);
      const y=(t.col+t.row)*canvas.height/(2*grid.rows);
      ctx.fillStyle=palette[t.terrain]??palette.sand!;
      ctx.fillRect(x,y,1,1);
    }
    previewReady=true;
  }catch{ /* Preview is optional; the game start reports initialization errors. */ }
}
openButton.addEventListener("click",()=>{home.hidden=true;maps.hidden=false;buttons[0]?.focus();void preview();});
document.querySelector("#start-back")?.addEventListener("click",()=>{if(loading)return;maps.hidden=true;home.hidden=false;openButton.focus();});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!menu.hidden&&!maps.hidden&&!loading){maps.hidden=true;home.hidden=false;openButton.focus();}});
for(const button of buttons)button.addEventListener("click",async()=>{
  if(loading)return;
  const id=Number(button.dataset.demoMap);
  if(id!==0&&id!==1)return;
  loading=true;for(const b of buttons)b.disabled=true;
  status.textContent="Wczytywanie mapy…";
  try{
    selectDemoMap(id as DemoMapId);
    if(id===1)await initializeMapOne();
    document.querySelector<HTMLElement>(".map-location b")!.textContent=activeMap.name;
    document.title="DOMINIUM — "+activeMap.name;
    // The game module measures the real viewport during initialization.
    // Keep it invisible, but laid out, until initialization finishes.
    app.hidden=false;app.classList.add("game-loading");app.inert=true;
    const {prepareLocalRuntime}=await import("./runtime/local-runtime");
    const size=id===1?200:Number(document.querySelector<HTMLSelectElement>("#local-map-size")!.value);
    const aiCount=id===1?1:Number(document.querySelector<HTMLSelectElement>("#local-ai")!.value);
    await prepareLocalRuntime({id:id===1?"imported-map-one":"frontier-balanced",size,participants:1+aiCount});
    await import("./main");
    app.classList.remove("game-loading");app.inert=false;
    menu.hidden=true;status.textContent="";
  }catch(error){
    console.error("DOMINIUM start failed",error);
    app.hidden=true;app.classList.remove("game-loading");
    status.textContent="Nie udało się uruchomić mapy. Odśwież stronę i spróbuj ponownie.";
    // The module may have partially initialized. Reload to reset cleanly.
    const retry=document.createElement("button");retry.textContent="Wróć do menu";retry.className="start-back";retry.addEventListener("click",()=>location.reload());status.after(retry);
  }
});
