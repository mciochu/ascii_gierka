import {hydrateIcons} from "./ui/action-icons";
import "./style.css";
import "./menu.css";
import "./multiplayer/menu.css";
import { installMultiplayerMenu } from "./multiplayer/menu";
import {configureScenario,isObserverScenario,SCENARIO_CATALOG,type ScenarioId} from "./maps/session-scenarios";
import {launchGameRuntime} from "./runtime/game-runtime";
import {removeRetiredSaves} from "./runtime/retired-saves";

// Storage may be disabled; old saves must not prevent starting a new game.
try{removeRetiredSaves(window.localStorage);}catch{/* Unavailable browser storage. */}
import { TERRAIN_RGB } from "./engine/minimap";
import { initializeMapOne, createMapOneGrid } from "./maps/map-01";

hydrateIcons();
const menu=document.querySelector<HTMLElement>("#start-menu")!;
const home=document.querySelector<HTMLElement>("#start-home")!;
const maps=document.querySelector<HTMLElement>("#start-maps")!;
const status=document.querySelector<HTMLElement>("#start-status")!;
const openButton=document.querySelector<HTMLButtonElement>("#demo-maps-button")!;
const buttons=[...maps.querySelectorAll<HTMLButtonElement>("[data-demo-map]")];
const lobby=installMultiplayerMenu();
const mode=document.querySelector<HTMLSelectElement>("#session-mode")!,sizeControl=document.querySelector<HTMLSelectElement>("#local-map-size")!,aiControl=document.querySelector<HTMLSelectElement>("#local-ai")!;
mode.onchange=()=>{const remote=mode.value==="remote";aiControl.options[3]!.disabled=remote;if(remote&&Number(aiControl.value)>2)aiControl.value="2";};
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
  const id=button.dataset.scenario as ScenarioId;
  const observer=isObserverScenario(id),remote=!observer&&mode.value==="remote",humans=observer?0:remote?2:1;
  const size=["battle-ai","ai-campaign","ai-stress"].includes(id)?800:id==="imported-map-one"?200:Number(sizeControl.value);
  const aiCount=id==="ai-economy"||id==="ai-castle"?1:id==="ai-stress"?4:id==="ai-campaign"?Math.max(2,Number(aiControl.value)):id==="battle-ai"?2:id==="frontier-balanced"?Math.min(4-humans,Number(aiControl.value)):2-humans;
  const scenario=configureScenario(id,size,humans,aiCount);
  if(remote){maps.hidden=true;lobby.openWithScenario(scenario);return;}
  loading=true;for(const b of buttons)b.disabled=true;
  status.textContent="Wczytywanie mapy…";
  try{
    if(id==="imported-map-one")await initializeMapOne();
    const label=SCENARIO_CATALOG.find(s=>s.id===id)!.name;
    document.title="DOMINIUM — "+label;
    const {prepareLocalRuntime}=await import("./runtime/local-runtime");
    await launchGameRuntime(await prepareLocalRuntime(scenario));
    status.textContent="";
  }catch(error){
    console.error("DOMINIUM start failed",error);
    status.textContent="Nie udało się uruchomić mapy. Odśwież stronę i spróbuj ponownie.";
    // The module may have partially initialized. Reload to reset cleanly.
    const retry=document.createElement("button");retry.textContent="Wróć do menu";retry.className="start-back";retry.addEventListener("click",()=>location.reload());status.after(retry);
  }
});
