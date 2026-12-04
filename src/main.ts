import {constructionRules} from "./engine/construction-rules";
import {referenceLocalCells} from "./engine/building-reference.ts";
import {DEFAULT_INPUT_SETTINGS,INPUT_SETTINGS_KEY,INPUT_THRESHOLDS,TouchGesture,isDoubleTap,keyboardActions,normalizeInputSettings,pointDistance,remapKey,type InputPoint,type InputSettings} from "./ui/game-input";
import {buildingNotices,type BuildingNotice} from "./ui/building-status";
import {storageBuildCost,type StorageType} from "./engine/logistics.ts";
import {buildingCost,shortageMessage,costText,affordableCount} from "./engine/action-costs";
import {renderCost} from "./ui/cost-display";
import {validateBuild,validateStorageExpansion,constructionPattern,BUILD_BATCH_LIMIT,type BuildPattern} from "./engine/construction";
import {canWorkMoat} from "./engine/warfare";
import {CombatSpatialIndex} from "./engine/unit-ai";
import {takeGameRuntime,type ChatMessage} from "./runtime/game-runtime";
import {createScenarioGrid,scenarioHunting,DEFAULT_SCENARIO,SCENARIO_CATALOG,isObserverScenario} from "./maps/session-scenarios";
import {sessionReports,sessionRanking,sessionDiplomacy} from "./ui/session-reports";
import {createActionIcon,hydrateIcons} from "./ui/action-icons";
import {SessionWorld} from "./rendering/session-world";
import {supportedBuild,sessionBuildingId,renderSessionInspector} from "./ui/session-inspector";
import {MATCH_BUILDINGS,MATCH_UNITS,foodTotal,type MatchSnapshot,type MatchCommand,type Resource} from "./engine/game-definitions";
import { wholeStock, wholeNumber } from "./ui/numbers";
import { Application, Container, Graphics } from "pixi.js";
import { initializeMapOne } from "./maps/map-01";
import { initRustEngine } from "./engine/rust-engine.ts";
import "./style.css";
import {
  DEFAULT_EFFULGENCE_SETTINGS,
  EFFULGENCE_SETTINGS_KEY,
  normalizeEffulgenceSettings,
  cellSizeForDensity,
  type EffulgenceSettings
} from "./engine/effulgence";
import { addGlyph, setGlyphTreeTerrainLift, type GlyphDisplay } from "./engine/glyph";
import { buildTacticalOverlay } from "./engine/tactical-overlay";
import {
  createFireSystemState, fireCells, restoreFireSystem,
  type FireSystemState
} from "./engine/fire-system";
import { createEffulgenceRenderGraph } from "./engine/render-graph";
import {fitBuildingProjection,spatialBuildingGeometry} from "./engine/building-geometry";
import { SelectionOverlay } from "./ui/selection-overlay";
import { pickVisibleUnit, pickArchitecturalSurface, canTargetPlatform, roofOrderAt, selectionFootprint, unitsInsideScreenRect, unitScreenCenter } from "./engine/selection";
import { MinimapRenderer } from "./ui/minimap";
import {
  createWorld, drawFootprintOutline,
  type GameEntity} from "./engine/world";
import {
  TAX_RULES,type TaxLevel,type RationLevel
} from "./engine/simulation";
import { BUILD_CATEGORIES, findBuildCategory, findBuildItem } from "./ui/catalog";
import {
  ISO_PROJECTION,
  viewportToWorld,
  viewportToWorldOnTerrain,
  worldPositionForCell,
  worldToCell,
  worldToViewport
} from "./engine/grid";
import {
  buildingFootprintForId,type FootprintPlacement
} from "./engine/placement";

function ensureSessionPrepared(runtime: ReturnType<typeof takeGameRuntime>): asserts runtime is NonNullable<ReturnType<typeof takeGameRuntime>> {
  if (!runtime) {
    throw new Error("Nie przygotowano wspólnej sesji DOMINIUM. Uruchom grę ponownie z menu.");
  }
}

const preparedRuntime=takeGameRuntime();
ensureSessionPrepared(preparedRuntime);
const gameRuntime:NonNullable<ReturnType<typeof takeGameRuntime>>=preparedRuntime;
let sessionState=gameRuntime.initial;
await Promise.all([initRustEngine(),(sessionState.scenario?.id==="imported-map-one")?initializeMapOne():Promise.resolve()]);

type ToolMode = "select" | "move" | "attack" | "attack-move" | "patrol" | "build" | "demolish";
const RATION_OPTIONS: [number, string][] = [
  [0, "Brak racji · −8"], [0.5, "Połowa · −4"], [1, "Normalne · 0"],
  [1.5, "Dodatkowe · +4"], [2, "Podwójne · +8"]
];
const MIN_CAMERA_ZOOM = 0.15;
const MAX_CAMERA_ZOOM = 2.0;
type CameraState = { x: number; y: number; zoom: number; rotation: number; center?:{x:number;y:number} };

type PointerSession = {
  pointerId: number;
  kind: "select" | "pan" | "context";
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  additive: boolean;
  toggle: boolean;
  startedAt:number;
  direction?:"up"|"right"|"down"|"left";
  nextRotate?:number;
};

const viewport = document.querySelector<HTMLDivElement>("#map-viewport")!;
const statusMessage = document.querySelector<HTMLElement>("#status-message")!;
const zoomLabel = document.querySelector<HTMLElement>("#zoom-label")!;
const modeLabel = document.querySelector<HTMLElement>("#mode-label")!;
const mapHint = document.querySelector<HTMLElement>("#map-hint")!;
const selectedCountLabel = document.querySelector<HTMLElement>("#selected-count")!;
const contextContent = document.querySelector<HTMLElement>("#context-content")!;
const contextTitle = document.querySelector<HTMLElement>("#context-title")!;
const contextSubtitle = document.querySelector<HTMLElement>("#context-subtitle")!;
const showPlanned = document.querySelector<HTMLInputElement>("#show-planned")!;
const buildPager = document.querySelector<HTMLElement>("#build-pager")!;
const buildPageLabel = document.querySelector<HTMLElement>("#build-page-label")!;
const buildPrevious = document.querySelector<HTMLButtonElement>("#build-previous")!;
const buildingSection = document.querySelector<HTMLSelectElement>("#building-section")!;
const buildNext = document.querySelector<HTMLButtonElement>("#build-next")!;
const selectionRect = document.querySelector<HTMLDivElement>("#selection-rect")!;
const hud = document.querySelector<HTMLElement>("#hud")!;
const hudReveal = document.querySelector<HTMLButtonElement>("#hud-reveal")!;
const mobileDock = document.querySelector<HTMLElement>("#mobile-dock")!;
const mobileSheetTitle = document.querySelector<HTMLElement>("#mobile-sheet-title")!;
const mobileSheetClose = document.querySelector<HTMLButtonElement>("#mobile-sheet-close")!;
const mobilePanToggle = document.querySelector<HTMLButtonElement>("#mobile-pan-toggle")!;
const minimap = document.querySelector<HTMLDivElement>("#minimap")!;
const minimapGrid = document.querySelector<HTMLCanvasElement>("#minimap-grid")!;
const minimapActors = document.querySelector<HTMLCanvasElement>("#minimap-actors")!;
const minimapCamera = document.querySelector<HTMLCanvasElement>("#minimap-camera")!;
const gestureMenu = document.querySelector<HTMLDivElement>("#gesture-menu")!;
const dialogOverlay = document.querySelector<HTMLDivElement>("#dialog-overlay")!;
const dialogTitle = document.querySelector<HTMLElement>("#dialog-title")!;
const dialogKicker = document.querySelector<HTMLElement>("#dialog-kicker")!;
const dialogContent = document.querySelector<HTMLElement>("#dialog-content")!;
const chatButton=document.querySelector<HTMLButtonElement>("#chat-button")!;
const chatMessages:ChatMessage[]=[];
const demolishButton = document.querySelector<HTMLButtonElement>("#demolish-button")!;

if (!viewport || !statusMessage || !zoomLabel || !modeLabel || !mapHint ||
    !selectedCountLabel || !contextContent || !contextTitle || !contextSubtitle || !selectionRect ||
    !hud || !hudReveal || !mobileDock || !mobileSheetTitle || !mobileSheetClose || !mobilePanToggle ||
    !minimap || !minimapGrid || !minimapActors || !minimapCamera || !gestureMenu ||
    !dialogOverlay || !dialogTitle || !dialogKicker || !dialogContent || !demolishButton) {
  throw new Error("DOMINIUM game interface is incomplete.");
}

const compactControlLayout=matchMedia("(max-width:760px), (hover:none) and (max-width:1024px) and (max-height:500px)");

const goldValue = document.querySelector<HTMLElement>("#gold-value");
const foodValue = document.querySelector<HTMLElement>("#food-value");
const woodValue = document.querySelector<HTMLElement>("#wood-value");
const stoneValue = document.querySelector<HTMLElement>("#stone-value");

const app = new Application();
await app.init({
  background: "#000000",
  width:viewport.clientWidth,
  height:viewport.clientHeight,
  antialias: true,
  autoDensity: true,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  preference: "webgl"
});

const canvas = app.canvas;
canvas.setAttribute("aria-label", "Mapa świata DOMINIUM");
canvas.tabIndex=0;
canvas.style.position = "absolute";
canvas.style.inset = "0";
canvas.style.width = "100%";
canvas.style.height = "100%";
canvas.style.zIndex = "0";
viewport.prepend(canvas);

const worldRoot = new Container();
worldRoot.sortableChildren = true;
app.stage.addChild(worldRoot);
const scenario=sessionState.scenario??DEFAULT_SCENARIO;
const world = createWorld(worldRoot,createScenarioGrid(scenario),scenarioHunting(scenario));
const replicatedWorld=new SessionWorld(world);
const effulgence = createEffulgenceRenderGraph(worldRoot, world.layers);
let effulgenceSettings: EffulgenceSettings = { ...DEFAULT_EFFULGENCE_SETTINGS };
try {
  const savedVisualSettings = localStorage.getItem(EFFULGENCE_SETTINGS_KEY);
  if (savedVisualSettings) effulgenceSettings = normalizeEffulgenceSettings(JSON.parse(savedVisualSettings));
} catch {
  effulgenceSettings = { ...DEFAULT_EFFULGENCE_SETTINGS };
}
effulgence.setSettings(effulgenceSettings);
  world.surface.setAppearance(effulgenceSettings.terrainTexture,false);
let entities = world.entities;
let inputUnitIndex = new CombatSpatialIndex<GameEntity>([]);
let inputBuildings:GameEntity[]=[];
const orderOverlay=new Graphics();
orderOverlay.eventMode="none";
app.stage.addChild(orderOverlay);
let buildPreviewLayer = new Container();
buildPreviewLayer.zIndex = 1000;
buildPreviewLayer.visible = false;
worldRoot.addChild(buildPreviewLayer);
effulgence.setLayers(world.layers, buildPreviewLayer);
let buildPreviewRing: GlyphDisplay | null = null;
let buildPreviewGlyph: GlyphDisplay | null = null;
let buildPreviewFootprintMarks: Graphics[] = [];
let buildPreviewFootprintKey = "";
let lastBuildPreviewClient: { x: number; y: number } | null = null;

let zoom = 1.0;
let flatProjection=false;
let cameraQuarter=0;
let wheelBookmark=-1;
const MAP_PIVOT = {x:world.grid.columns*world.grid.tileWidth/2,y:world.grid.rows*world.grid.tileHeight/2};
/** Apply projection only to the visual scene; simulation coordinates stay untouched. */
function applyIsometricCameraTransform(): void {
  if(flatProjection){worldRoot.rotation=0;worldRoot.skew.set(0,0);worldRoot.scale.set(zoom);worldRoot.rotation=cameraQuarter*Math.PI/2;return;}
  worldRoot.rotation = ISO_PROJECTION.rotation + cameraQuarter*Math.PI/2;
  const skew = cameraQuarter%2 ? -ISO_PROJECTION.skew : ISO_PROJECTION.skew;
  worldRoot.skew.set(skew,skew);
  worldRoot.scale.set(zoom * ISO_PROJECTION.baseScale);
}
let mode: ToolMode = "select";
let paused = false;
const initialPlayer=sessionState.players[sessionState.self]!;
 // Presentation-only values, never a second hudState.
 const hudState={gold:initialPlayer.stock.gold,wood:initialPlayer.stock.wood,stone:initialPlayer.stock.stone,food:foodTotal(initialPlayer.stock),population:initialPlayer.population,housing:initialPlayer.housing,unemployed:initialPlayer.population-initialPlayer.employed,popularity:initialPlayer.popularity,month:initialPlayer.month,speed:40,tax:initialPlayer.economy?.tax??("none" as TaxLevel),ration:initialPlayer.economy?.ration??(1 as RationLevel)};
let fireSystem: FireSystemState = createFireSystemState();
const fireVisuals = new Map<string, GlyphDisplay>();
let gold = hudState.gold;
let food = hudState.food;
let wood = hudState.wood;
let stone = hudState.stone;
let pointerSession: PointerSession | null = null;
let lastClick: {id:string; at:number; point:InputPoint; device:string} | null = null;
let inputSettings:InputSettings=DEFAULT_INPUT_SETTINGS;
try{inputSettings=normalizeInputSettings(JSON.parse(localStorage.getItem(INPUT_SETTINGS_KEY)??"null"));}catch{}
const touchGesture=new TouchGesture();
const touchIds=new Set<number>();
let holdTimer=0;
let touchBuild:{start:InputPoint;point:InputPoint;line:boolean;worldStart:InputPoint;worldPoint:InputPoint}|null=null;
let touchLineHandle:"start"|"end"|null=null;
let pendingBuildPreview:InputPoint|null=null;
let mobileAddMode=false;
let mobileQueueMode=false;
let lastTouchInput=false;
const selectedIds = new Set<string>();
const selectionOverlay = new SelectionOverlay(document.querySelector<HTMLCanvasElement>("#selection-overlay")!);
const controlGroups = new Map<number, string[]>();
const keysDown = new Set<string>();
let activeCategoryId = "castle";
let buildPage = 0;
let buildCatalogKey="";
let selectedBuildItemId: string | null = null;
let hudVisible = true;
let mobileBoxMode = false;
let flattenLatched = false;
let temporaryFlatten = false;
let edgePointer: { x: number; y: number } | null = null;
let minimapPointerId: number | null = null;
let lastSelectedGroupKey: { number: number; at: number } | null = null;
let lastCameraBeforeJump: CameraState | null = null;
const cameraBookmarks = new Map<number, CameraState>();
let minimapRefresh = 0;
const villagerViews = new Map<string, GlyphDisplay>();

let notices:BuildingNotice[]=[];let showBuildingNotices=true;try{showBuildingNotices=localStorage.getItem("dominium.hud.building-notices")!=="0";}catch{}
const warningButton=document.createElement("button");warningButton.className="building-warning-button";warningButton.hidden=true;warningButton.type="button";statusMessage.after(warningButton);let noticeCursor=0;
warningButton.onclick=()=>{const warnings=notices.filter(n=>n.priority<6);if(!warnings.length)return;const n=warnings[noticeCursor++%warnings.length]!;const e=entities.find(e=>e.id===n.id);if(e){setMode("select");centerCameraOnPoint(e);replaceSelection([e]);setStatus(e.name+": "+n.text);}};
let lastViewportCenter = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };

function setStatus(message: string): void {
  statusMessage.textContent = message;
}

function allSelected(): GameEntity[] {
  const selection:GameEntity[]=[];
  for(const id of selectedIds){const entity=replicatedWorld.find(id);if(entity)selection.push(entity);}
  return selection;
}


function selectedUnits(): GameEntity[] {
  return allSelected().filter((entity) => entity.kind === "unit" && entity.team === "player" && entity.unitClass!=="dogs");
}
let selectedStorageParentId:string|null=null;
function placementPrice(id:string){return selectedStorageParentId?storageBuildCost(sessionBuildingId(id) as StorageType):buildingCost(id)??{};}
function placementSize(id:string):{width:number;height:number;referenceId?:string}{const root=selectedStorageParentId&&replicatedWorld.find(selectedStorageParentId),rule=MATCH_BUILDINGS[sessionBuildingId(id)];return root?{width:root.footprintWidth??rule.width,height:root.footprintHeight??rule.height}:rule??buildingFootprintForId(id);}
function placementCommand(point:{x:number;y:number}):MatchCommand{return selectedStorageParentId?{type:"expand-storage",building:selectedStorageParentId,...point}:{type:"build",building:sessionBuildingId(selectedBuildItemId!),...point};}
function previewValidation(itemId:string,point:{x:number;y:number}){
 const p=sessionState.players[sessionState.self]!;
 const rules=constructionRules(scenario);
 const own={team:"player" as const,side:sessionState.self,stock:p.stock,worksites:p.economy?.worksites??[],paused:sessionState.paused,
  limits:rules.limits,territory:rules.territory,maxBuildings:rules.compactLimit,objectCount:sessionState.objectCount};
 return selectedStorageParentId?validateStorageExpansion(world.grid,entities,own,selectedStorageParentId,point.x,point.y):validateBuild(world.grid,entities,own,scenarioHunting(scenario),sessionBuildingId(itemId),point.x,point.y);
}


function syncBuildPreviewFootprint(
  footprint: FootprintPlacement | null,
  color: string
): void {
  const nextKey = footprint
    ? [footprint.col, footprint.row, footprint.width, footprint.height, color].join(":")
    : "";
  if (nextKey !== buildPreviewFootprintKey) {
    for (const marker of buildPreviewFootprintMarks) marker.destroy();
    buildPreviewFootprintMarks = [];
    buildPreviewFootprintKey = nextKey;
    if (footprint) {
      buildPreviewFootprintMarks = drawFootprintOutline(buildPreviewLayer, world.grid, footprint, {
        color, alpha: 0.34
      });
    }
  }
}

function buildPreviewFootprint(itemId:string,point:{x:number;y:number}):FootprintPlacement|null{
 const tile=worldToCell(world.grid,point);if(!tile)return null;
 const size=placementSize(itemId),width=size.width,height=size.height;
 const col=tile.col-Math.floor((width-1)/2),row=tile.row-Math.floor((height-1)/2),cells=[];
 const mask=size.referenceId?referenceLocalCells(size.referenceId):Array.from({length:width*height},(_,i)=>({x:i%width,y:Math.floor(i/width)}));
 for(const c of mask)if(worldPositionForCell(world.grid,col+c.x,row+c.y))cells.push({col:col+c.x,row:row+c.y});
 if(!cells.length)return null;
 return {col,row,width,height,cells,referenceId:size.referenceId,center:{x:point.x+(width%2===0?world.grid.tileWidth/2:0),y:point.y+(height%2===0?world.grid.tileHeight/2:0)}};
}

function updateBuildPreview(clientX: number, clientY: number): void {
  if (mode !== "build" || !selectedBuildItemId) {
    buildPreviewLayer.visible = false;
    return;
  }
  lastBuildPreviewClient = { x: clientX, y: clientY };
  const rect = viewport.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    buildPreviewLayer.visible = false;
    return;
  }
  const worldPoint = touchBuild?.worldPoint??screenToWorld(clientX,clientY);
  const tile = worldToCell(world.grid, worldPoint);
  const point = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
  if (!point) {
    buildPreviewLayer.visible = false;
    return;
  }

  placementCount=1;
  const validation=previewValidation(selectedBuildItemId,point),valid=validation.ok;
  placementReason=validation.ok?"Można budować.":validation.reasons.filter(r=>!r.startsWith("Brakuje:")).join(" · ");refreshBuildCosts();
  const item = findBuildItem(selectedBuildItemId);
  const glyph = item?.glyph ?? "◇";
  const color = valid ? "#9aa36d" : "#96372f";
  const footprint = validation.ok&&validation.footprint?validation.footprint:buildPreviewFootprint(selectedBuildItemId, point);
  const anchor = footprint?.center ?? point;
  const lineStart=touchBuild?.line?touchBuild.worldStart:
    pointerSession?.kind==="select"&&pointerSession.moved?screenToWorld(pointerSession.startX,pointerSession.startY):null;
  if(lineStart&&lineType(selectedBuildItemId)){
   const points=constructionPattern(world.grid,lineStart,point,buildPattern);placementCount=Math.max(1,points.length);refreshBuildCosts();
   const key=selectedBuildItemId+":"+buildPattern+":"+points.map(p=>p.x+","+p.y).join(";")+":"+JSON.stringify(sessionState.players[sessionState.self]!.stock);
   if(key!==buildPreviewFootprintKey){for(const marker of buildPreviewFootprintMarks)marker.destroy();buildPreviewFootprintMarks=[];buildPreviewFootprintKey=key;
   let blocked=false;const max=affordableCount(buildingCost(selectedBuildItemId)??{},sessionState.players[sessionState.self]!.stock);
   for(const [i,p] of points.entries()){const v=previewValidation(selectedBuildItemId,p);blocked ||= !v.ok||i>=max;const fp=buildPreviewFootprint(selectedBuildItemId,p);if(fp)buildPreviewFootprintMarks.push(...drawFootprintOutline(buildPreviewLayer,world.grid,fp,{color:blocked?"#96372f":"#9aa36d",alpha:.5}));}}
  }else syncBuildPreviewFootprint(footprint, color);

  if (!buildPreviewRing) {
    buildPreviewRing = addGlyph(buildPreviewLayer, {
      char: "◇", x: anchor.x, y: anchor.y, size: Math.min(32, world.grid.tileWidth * 2.5), color, alpha: 0.76,
      weight: "bold", stroke: "#090d0d", strokeWidth: 1
    });
  } else {
    buildPreviewRing.position.set(anchor.x, anchor.y);
    buildPreviewRing.style.fill = color;
    buildPreviewRing.alpha = 0.76;
  }
  if (!buildPreviewGlyph) {
    buildPreviewGlyph = addGlyph(buildPreviewLayer, {
      char: glyph, x: anchor.x, y: anchor.y - 1, size: Math.min(18, world.grid.tileWidth * 1.35), color,
      alpha: 0.98, weight: "bold", stroke: "#090d0d", strokeWidth: 1
    });
  } else {
    buildPreviewGlyph.text = glyph;
    buildPreviewGlyph.position.set(anchor.x, anchor.y - 1);
    buildPreviewGlyph.style.fill = color;
    buildPreviewGlyph.alpha = 0.98;
  }
  buildPreviewLayer.visible = true;
}

function setMode(next: ToolMode): void {
  if (paused && next !== "select") {
    setStatus("Gra jest wstrzymana — nie można rozpoczynać budowania ani wydawać rozkazów.");
    next = "select";
  }
  const wasBuilding=mode==="build";mode = next;
  if(next!=="build")clearTouchBuild();
  if(wasBuilding&&next!=="build"){selectedStorageParentId=null;selectedBuildItemId=null;placementReason="";placementCount=1;renderBuildCategory();}
  buildPreviewLayer.visible = mode === "build" && (!lastTouchInput || !!touchBuild);
  if (buildPreviewLayer.visible && lastBuildPreviewClient) {
    updateBuildPreview(lastBuildPreviewClient.x, lastBuildPreviewClient.y);
  }
  demolishButton.classList.toggle("active", mode === "demolish");
  const labels: Record<ToolMode, string> = {
    select:"ZAZNACZANIE",move:"RUCH",attack:"ATAK","attack-move":"ATAK W RUCHU",patrol:"PATROL",build:"BUDOWANIE",demolish:"BURZENIE"
  };
  const hints: Record<ToolMode, string> = {
    select: inputSettings.profile==="modern"?"LPM: WYBÓR · PPM: ROZKAZ":"LPM: WYBÓR / ROZKAZ · SHIFT+LPM: KOLEJNY PUNKT TRASY",
    move:"WSKAŻ DOSTĘPNY TEREN",
    attack:"WSKAŻ PRZECIWNIKA",
    "attack-move": "WSKAŻ CEL ATAKU W RUCHU",
    patrol:"WSKAŻ DRUGI KONIEC TRASY PATROLU",
    build: "LPM POSTAW WYBRANĄ BUDOWLĘ · PPM ANULUJE",
    demolish: "LPM WYBIERZ WŁASNĄ WIEŻĘ DO BURZENIA · PPM ANULUJE"
  };
  modeLabel.textContent = labels[mode] ?? labels.select;
  mapHint.textContent = lastTouchInput&&mode==="select"?"DOTKNIJ: WYBIERZ / ROZKAŻ · PRZESUŃ: KAMERA · PRZYTRZYMAJ: ZAZNACZ OBSZAR":hints[mode];
}

function renderBuildCategory(): void {
  buildingSection.hidden = true;
  contextContent.classList.remove("building-inspector", "orders-inspector","build-placement");
  if(mode==="build"&&selectedBuildItemId){renderPlacementPanel();return;}
  const category = findBuildCategory(activeCategoryId) ?? BUILD_CATEGORIES[0]!;
  contextTitle.textContent = category.name.toLocaleUpperCase("pl-PL");
  contextSubtitle.textContent = category.description;
  contextContent.classList.add("build-catalog");
  const style = getComputedStyle(contextContent);
  const gap = 4;
  const tileWidth = Number.parseFloat(style.getPropertyValue("--build-tile-width")) || 94;
  const tileHeight = Number.parseFloat(style.getPropertyValue("--build-tile-height")) || 78;
  const columns = Math.max(1, Math.floor((contextContent.clientWidth + gap) / (tileWidth + gap)));
  const height = contextContent.clientHeight - Number.parseFloat(style.paddingTop);
  const rows = Math.max(1, Math.floor((height + gap) / (tileHeight + gap)));
  const pageSize = columns * rows;
  const items = category.items.filter((item) => item.implemented || showPlanned.checked);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  buildPage = Math.min(buildPage, pageCount - 1);
  buildPager.hidden = pageCount === 1;
  buildPrevious.disabled = buildPage === 0;
  buildNext.disabled = buildPage === pageCount - 1;
  buildPageLabel.textContent = (buildPage + 1) + "/" + pageCount;

  const start = buildPage * pageSize;
  const key=[category.id,selectedBuildItemId,columns,pageSize,buildPage,showPlanned.checked].join(":");
  if(key===buildCatalogKey&&contextContent.firstElementChild?.classList.contains("build-list"))return;
  buildCatalogKey=key;
  const focused = document.activeElement;
  const list = document.createElement("div");
  list.className = "build-list";
  list.style.setProperty("--build-columns", String(columns));
  for (const item of items.slice(start, start + pageSize)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "build-item";
    button.classList.toggle("unavailable", !item.implemented || (!supportedBuild(item.id)));
    if(!supportedBuild(item.id))button.disabled=true;
    button.classList.toggle("selected", selectedBuildItemId === item.id);
    button.dataset.buildId = item.id;
    button.setAttribute("aria-pressed", String(selectedBuildItemId === item.id));
    const price=buildingCost(item.id)??{};const details = [item.name, costText(price),shortageMessage(price,sessionState.players[sessionState.self]!.stock), !supportedBuild(item.id)?"Jeszcze niedostępne w sesji":!item.implemented&&"Planowane", item.note].filter(Boolean).join(" · ");
    button.title = details;
    button.setAttribute("aria-label", details);
    const glyph = document.createElement("span");
    glyph.className = "build-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.append(createActionIcon(item.id,category.id));
    const label = document.createElement("b");
    label.textContent = item.name.replace(/ \([^)]*\)$/, "");
    const costs=document.createElement("div");renderCost(costs,price,sessionState.players[sessionState.self]!.stock);button.classList.toggle("cost-blocked",!!shortageMessage(price,sessionState.players[sessionState.self]!.stock));button.append(glyph, label,costs);
    button.addEventListener("click", () => selectBuildItem(item.id));
    list.append(button);
  }
  contextContent.replaceChildren(list);
  if (focused instanceof HTMLButtonElement && focused.dataset.buildId) {
    list.querySelector<HTMLButtonElement>('[data-build-id="' + focused.dataset.buildId + '"]')?.focus({ preventScroll: true });
  }
}

let placementReason="",placementCount=1;
let buildPattern:BuildPattern="line";
function renderPlacementPanel():void{
 const id=selectedBuildItemId;if(!id)return;const item=findBuildItem(id),rule=placementSize(id),price=placementPrice(id);
 contextContent.classList.remove("build-catalog","orders-inspector","building-inspector");contextContent.classList.add("build-placement");buildPager.hidden=true;
 contextTitle.textContent=(selectedStorageParentId?"Rozbudowa · ":"")+(item?.name??id);contextSubtitle.textContent="Budowanie · "+(rule?(rule.width+" × "+rule.height+" pól"):"Ulepszenie");
 const header=document.createElement("div");header.className="placement-heading";header.append(createActionIcon(id));const desc=document.createElement("span");desc.textContent=selectedStorageParentId?"Wskaż wolne miejsce przylegające bokiem do magazynu.":item?.note??"Wskaż pole na mapie.";header.append(desc);
 const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Anuluj";cancel.onclick=()=>{setMode("select");};header.append(cancel);
 lastCostKey="";const costs=document.createElement("div");costs.id="placement-cost";renderCost(costs,price,sessionState.players[sessionState.self]!.stock,true);
 const confirm=document.createElement("button");confirm.id="confirm-touch-build";confirm.type="button";confirm.hidden=!touchBuild;
 confirm.textContent="Buduj";confirm.onclick=commitTouchBuild;header.append(confirm);
 const status=document.createElement("div");status.id="placement-reason";status.setAttribute("role","status");contextContent.replaceChildren(header,costs,status);
 if(lineType(id)){
  const shape=document.createElement("select");shape.setAttribute("aria-label","Kształt budowy");
  const entries:[BuildPattern,string][]=[["line","Linia"],["perimeter","Obwód"],["double-perimeter","Podwójny obwód"]];
  if(id==="moat-plan")entries.push(["area","Cały obszar"]);
  for(const [value,name] of entries)shape.add(new Option(name,value));
  shape.value=buildPattern;
  shape.onchange=()=>{
   buildPattern=shape.value as BuildPattern;
   buildPreviewFootprintKey="";
   if(lastBuildPreviewClient)queueBuildPreview(lastBuildPreviewClient);
  };
  contextContent.insertBefore(shape,costs);
 }
 refreshBuildCosts();
}
let lastCostKey="";
function refreshBuildCosts(){
 const stock=sessionState.players[sessionState.self]!.stock;
 if(contextContent.classList.contains("build-placement")&&selectedBuildItemId){
 const cost=placementPrice(selectedBuildItemId),element=document.querySelector<HTMLElement>("#placement-cost"),status=document.querySelector<HTMLElement>("#placement-reason");const key=JSON.stringify([selectedBuildItemId,placementCount,stock]);
 if(element&&key!==lastCostKey){renderCost(element,cost,stock,true,placementCount);lastCostKey=key;}
 const message=[placementCount>1?"Plan: "+placementCount+" pól · zasoby na "+affordableCount(cost,stock,placementCount):"",shortageMessage(cost,stock,placementCount),placementReason].filter(Boolean).join(" · ")||"Wybierz pole · dostępnych: "+affordableCount(cost,stock);
 if(status&&status.textContent!==message)status.textContent=message;
 }else if(contextContent.classList.contains("build-catalog")){
 for(const b of contextContent.querySelectorAll<HTMLButtonElement>("[data-build-id]")){const price=buildingCost(b.dataset.buildId!)??{},cost=b.querySelector<HTMLElement>(".cost-strip"),key=JSON.stringify(Object.keys(price).map(k=>stock[k as Resource]));if(cost&&b.dataset.stockKey!==key){b.dataset.stockKey=key;renderCost(cost,price,stock);const lack=shortageMessage(price,stock);b.classList.toggle("cost-blocked",!!lack);const item=findBuildItem(b.dataset.buildId!);b.title=[item?.name,costText(price),lack,item?.note].filter(Boolean).join(" · ");b.setAttribute("aria-label",b.title);}}
 }
}
function selectBuildItem(itemId: string,storageParentId:string|null=null): void {
  if(!supportedBuild(itemId)){setStatus("Ta mechanika nie jest jeszcze dostępna we wspólnym silniku.");return;}
  const item = findBuildItem(itemId);
  if (!item) return;
  if (item.implemented && paused) {
    setStatus("Gra jest wstrzymana — wznów symulację, aby rozpocząć budowanie.");
    return;
  }
  selectedIds.clear();selectionOverlay.setSelection([]);
  clearTouchBuild();placementReason="";placementCount=1;buildPattern="line";selectedStorageParentId=storageParentId;selectedBuildItemId = itemId;
  if (!item.implemented) {
    setMode("select");
    setStatus(item.name + ": " + (item.note ?? "Mechanika nie jest jeszcze dostępna."));
    return;
  }
  setMode("build");renderPlacementPanel();
  setStatus([item.name,costText(placementPrice(itemId)),shortageMessage(placementPrice(itemId),sessionState.players[sessionState.self]!.stock)|| (storageParentId?"Dostaw do istniejącego magazynu.":"Wybierz odpowiednie pole na mapie.")].join(" · "));
}

function setResources(): void {
  gold = hudState.gold; food = hudState.food; wood = hudState.wood; stone = hudState.stone;
  if (goldValue) goldValue.textContent = wholeStock(gold);
  if (foodValue) foodValue.textContent = wholeStock(food);
  if (woodValue) woodValue.textContent = wholeStock(wood);
  if (stoneValue) stoneValue.textContent = wholeStock(stone);
  const scribeGold = document.querySelector<HTMLElement>("#scribe-gold");
  if (scribeGold) scribeGold.textContent = wholeStock(gold);
  updateScribe();
}

function updateScribe(): void {
  const popularity = document.querySelector<HTMLElement>("#scribe-popularity");
  const population = document.querySelector<HTMLElement>("#scribe-population");
  const face = document.querySelector<HTMLElement>("#scribe-face");
  if (popularity) {
    popularity.textContent = wholeNumber(hudState.popularity);
    popularity.style.color = hudState.popularity >= 50 ? "#87966b" : "#a63832";
  }
  if (population) population.textContent = hudState.population + "/" + hudState.housing;
  const unemployed = document.querySelector<HTMLElement>("#scribe-unemployed");
  if (unemployed) unemployed.textContent = hudState.unemployed + " PRZY OGNISKU";
  if (face) {
    if(!face.querySelector("svg"))face.replaceChildren(createActionIcon("ui:popularity"));
    face.style.color = hudState.popularity >= 50 ? "#d1b16e" : "#96372f";
  }
}

function selectionCamera() {
  return { position:{x:worldRoot.position.x,y:worldRoot.position.y}, pivot:MAP_PIVOT, zoom,flat:flatProjection,quarter:cameraQuarter };
}
function updateBuildingNotices(snapshot:MatchSnapshot){
 notices=buildingNotices(snapshot,world.grid.tileWidth);
 const count=notices.filter(n=>n.priority<6).length;warningButton.hidden=!showBuildingNotices||!count;
 const label="Problemy: "+count;if(warningButton.dataset.label!==label){warningButton.dataset.label=label;warningButton.replaceChildren(createActionIcon("ui:warning"),document.createTextNode(label));warningButton.title="Przejdź do kolejnego problemu w osadzie";}
}
function renderSelectionOverlay():void {
  selectionOverlay.render(world.grid,selectionCamera(),flattenLatched||temporaryFlatten);
}

function renderCivilianViews(villagers:readonly {id:string;x:number;y:number;role:string;status:string;cargo:boolean;cargoResource?:string;ox?:boolean}[]):void{
  const activeIds = new Set(villagers.map((villager) => villager.id));
  for (const [id, glyph] of villagerViews) {
    if (!activeIds.has(id)) { glyph.destroy(); villagerViews.delete(id); }
  }

  const cargoGlyph:Record<string,string>={wood:"▰",stone:"▦",iron:"▰",pitch:"◉",wheat:"♒",flour:"▤",hops:"✿",beer:"▥",apples:"●",cheese:"◒",meat:"♦",bread:"▱",bow:"⌒",crossbow:"×",spear:"†",pike:"╫",mace:"M",sword:"‡",leatherArmor:"▣",plateArmor:"▣",cows:"♞"};
  for (const villager of villagers) {
    let glyph = villagerViews.get(villager.id);
    if (!glyph) {
      glyph = addGlyph(world.layers.actors, {
        char: villager.role === "priest" ? "♙" : "♟",
        x: villager.x, y: villager.y, size: 19,
        color: villager.status === "leaving" ? "#96372f" : villager.cargo ? "#d1b16e" : villager.role === "priest" ? "#eee4c9" : "#9aa36d",
        alpha: 0.96, stroke: "#10140f", strokeWidth: 1,
        material: "unit", height: 0.24, entityId: villager.id,
      });
      villagerViews.set(villager.id, glyph);
    }
    glyph.text = villager.ox?"♞":villager.cargo&&villager.cargoResource?cargoGlyph[villager.cargoResource]??"▰":villager.role === "priest" ? "♙" : "♟";
    glyph.style.fill = villager.status === "leaving" ? "#96372f" : villager.cargo ? "#d1b16e" : villager.role === "priest" ? "#eee4c9" : "#9aa36d";

    glyph.position.set(villager.x, villager.y);
    const terrainRise = Math.max(0,worldToCell(world.grid,villager)?.elevation??0)*world.grid.heightStep;
    setGlyphTreeTerrainLift(glyph, flattenLatched||temporaryFlatten?0:terrainRise);
  }

}








function renderSelectionPanel(): void {
  contextContent.classList.remove("build-catalog");
  buildPager.hidden = true;
  buildingSection.hidden = true;
  contextContent.classList.remove("building-inspector", "orders-inspector","build-placement");
  const selection = allSelected();
  selectedCountLabel.textContent = String(selection.length);

  if (selection.length === 0) {
    if (hud.dataset.mobilePanel === "selected") {
      contextTitle.textContent = "BRAK ZAZNACZENIA";
      contextSubtitle.textContent = "DOTKNIJ OBIEKT NA MAPIE, ABY ZOBACZYĆ JEGO SZCZEGÓŁY";
      contextContent.innerHTML = '<div class="empty-context"><span data-hud-icon="ui:select"></span><b>Nic nie zaznaczono</b><p>Dotknij budynku lub żołnierza na mapie. Tutaj pojawią się jego informacje i dostępne rozkazy.</p></div>';hydrateIcons(contextContent);
    } else {
      renderBuildCategory();
    }
    return;
  }

  selectedBuildItemId = null;
  contextTitle.textContent = selection.length === 1 ? "PANEL OBIEKTU" : "PANEL WIELU OBIEKTÓW";
  contextSubtitle.textContent = selection.length + " ZAZNACZONYCH · DANE I DOSTĘPNE ROZKAZY";
  contextTitle.textContent=selection.length===1?selection[0]!.name:"Zaznaczenie · "+selection.length;
  contextContent.classList.add("orders-inspector");
  renderSessionInspector(contextContent,selection,sessionState,c=>void sendCommand(c),()=>setMode("attack-move"),()=>setMode("patrol"));
  const units=selectedUnits();
  if(units.length){
    const controls=document.createElement("div");controls.className="selection-tools";
    for(const [label,action] of [["Ruch",()=>setMode("move")],["Atak",()=>setMode("attack")],["Odznacz",()=>{setMode("select");clearSelection();}]] as const){
      const button=document.createElement("button");button.type="button";button.textContent=label;button.onclick=action;controls.append(button);
    }
    const classes=new Map<string,GameEntity[]>();
    for(const unit of units){const type=unit.unitClass??unit.name;const matches=classes.get(type)??[];matches.push(unit);classes.set(type,matches);}
    for(const matches of classes.values()){
      if(classes.size<2)break;
      const button=document.createElement("button");button.type="button";button.textContent=matches[0]!.name+" ×"+matches.length;
      button.onclick=()=>replaceSelection(matches);
      button.oncontextmenu=event=>{event.preventDefault();const ids=new Set(matches.map(u=>u.id));replaceSelection(units.filter(u=>!ids.has(u.id)));};
      controls.append(button);
    }
    const groups=document.createElement("button");groups.type="button";groups.textContent="Grupy";
    groups.onclick=openControlGroups;controls.append(groups);
    contextContent.append(controls);
  }
}



function updateSelection(): void {
  replicatedWorld.setStorageInspection([...selectedIds]);
  selectionOverlay.setSelection(allSelected());
  renderSelectionOverlay();
  renderSelectionPanel();
}

function replaceSelection(items: GameEntity[]): void {
  selectedIds.clear();
  for (const entity of items) selectedIds.add(entity.id);
  updateSelection();
}

function clearSelection(): void {
  selectedIds.clear();
  updateSelection();
}

function toggleSelection(entity: GameEntity): void {
  if (selectedIds.has(entity.id)) selectedIds.delete(entity.id);
  else selectedIds.add(entity.id);
  updateSelection();
}

function screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return viewportToWorldOnTerrain(
    { x: screenX - rect.left, y: screenY - rect.top },
    {
      position: { x: worldRoot.position.x, y: worldRoot.position.y },
      pivot: MAP_PIVOT,
      zoom,flat:flatProjection,quarter:cameraQuarter,
    },
    world.grid,
    flattenLatched || temporaryFlatten
  );
}

function findEntityAt(x:number,y:number,screen?:InputPoint,touch=false):GameEntity|null {
  const camera=selectionCamera();
  const point=screen??worldToViewport({x,y},camera);
  const radius=Math.max(touch?22:10,cellSizeForDensity(effulgence.getSettings().density)[1]*1.05,12.5*zoom);
  const buildings=inputBuildings.filter(e=>e.group.visible);
  const unit=screen ? pickVisibleUnit(inputUnitIndex.unitsNear(viewportToWorld(screen,camera),260+radius*3/zoom).filter(e=>e.group.visible),
    world.grid,camera,flatProjection,point,radius,buildings) : null;
  if(unit)return unit;
  const architecture=screen?pickArchitecturalSurface(buildings,world.grid,camera,point):null;
  if(architecture)return architecture;
  const tile=worldToCell(world.grid,{x,y});
  for(const id of [tile?.campfireOwner,tile?.structureId,tile?.fortificationId]){
    const e=id&&replicatedWorld.find(id);
    if(!e||!e.group.visible||e.health<=0)continue;
    if(e.campfire&&Math.abs(x-e.campfire.x)<world.grid.tileWidth&&Math.abs(y-e.campfire.y)<world.grid.tileHeight)return e;
    if(e.footprintLayout&&tile?.structureId===e.id)return e;
    const f=selectionFootprint(e,world.grid);
    if(x>=f.left&&x<f.right&&y>=f.top&&y<f.bottom)return e;
  }
  return null;
}

function showTouchTargetChoices(center:InputPoint,point:InputPoint,hit:GameEntity,add:boolean):boolean{
  if(hit.kind!=="unit"||hit.team!=="player")return false;
  const camera=selectionCamera(),ground=viewportToWorld(center,camera);
  const distance=(unit:GameEntity)=>pointDistance(center,unitScreenCenter(unit,world.grid,camera,flatProjection));
  const closest=distance(hit);
  if(closest<10)return false;
  const buildings=inputBuildings.filter(e=>e.group.visible);
  const candidates=inputUnitIndex.unitsNear(ground,260+66/zoom).filter(unit=>unit.group.visible&&unit.team==="player"&&
    distance(unit)<=Math.min(22,closest+5)&&pickVisibleUnit([unit],world.grid,camera,flatProjection,center,24,buildings))
    .sort((a,b)=>distance(a)-distance(b)).slice(0,6);
  if(candidates.length<2)return false;
  openDialog("WYBIERZ JEDNOSTKĘ","ZAZNACZENIE",'<div class="dialog-actions" id="touch-target-choices"></div>');
  const choices=dialogContent.querySelector("#touch-target-choices")!;
  for(const [i,unit] of candidates.entries()){
    const button=document.createElement("button");button.type="button";button.textContent=(i+1)+". "+unit.name;
    button.onclick=()=>{closeDialog();if(replicatedWorld.find(unit.id)?.health)selectClickedEntity(unit,false,add,point,"touch");};
    choices.append(button);
  }
  return true;
}

function showMobileSelection(): void {
  if (selectedIds.size && compactControlLayout.matches) setMobilePanel("selected");
}

function selectBox(a:{x:number;y:number},b:{x:number;y:number},additive:boolean,toggle:boolean):void {
  const hits=unitsInsideScreenRect(entities,world.grid,selectionCamera(),flattenLatched||temporaryFlatten,a,b);

  if (!additive && !toggle) selectedIds.clear();
  for (const entity of hits) {
    if (toggle && selectedIds.has(entity.id)) selectedIds.delete(entity.id);
    else selectedIds.add(entity.id);
  }
  updateSelection();
  showMobileSelection();
  setStatus(hits.length
    ? "Zaznaczono " + hits.length + " jednostek. " + (lastTouchInput?"Dotknij celu.":inputSettings.profile==="modern"?"Wskaż cel PPM.":"Wskaż cel LPM.")
    : additive || toggle ? "Nie znaleziono kolejnych jednostek w zaznaczonym obszarze." : "Pusty obszar — zaznaczenie wyczyszczone.");
}
function selectClickedEntity(entity: GameEntity, additive: boolean, toggle: boolean, point:InputPoint,device:string): void {
  if (toggle) {
    toggleSelection(entity);
  } else if (additive) {
    selectedIds.add(entity.id);
    updateSelection();
  } else {
    replaceSelection([entity]);
  }
  showMobileSelection();

  if (entity.kind === "unit" && entity.team === "player") {
    const now = performance.now();
    if (!toggle && !additive && lastClick?.id === entity.id && lastClick.device === device && isDoubleTap(lastClick,{point,at:now})) {
      const camera = {
        position: { x: worldRoot.position.x, y: worldRoot.position.y },
        pivot: MAP_PIVOT,
        zoom,flat:flatProjection,quarter:cameraQuarter,
      };
      const viewportSize = { width: viewport.clientWidth, height: viewport.clientHeight };
      const sameType = entities.filter((candidate) =>
        candidate.kind === "unit" &&
        candidate.team === "player" &&
        candidate.unitClass === entity.unitClass &&
        candidate.health > 0 && (() => { const p=unitScreenCenter(candidate,world.grid,camera,flattenLatched||temporaryFlatten); return p.x>=0&&p.x<=viewportSize.width&&p.y>=0&&p.y<=viewportSize.height; })()
      );
      replaceSelection(sameType);
      setStatus(`Wybrano wszystkie widoczne jednostki typu: ${entity.unitClass ?? entity.name}.`);
      lastClick = null;
      return;
    }
    lastClick = {id:entity.id,at:now,point,device};
  } else {
    lastClick = null;
  }
  setStatus(`Wybrano: ${entity.name}.`);
}

function issueFormationOrder(x: number, y: number, queued: boolean): void {
  const ids=selectedUnits().map(u=>u.id);if(ids.length)void sendCommand({type:"move",ids,x,y,queued});return;
}

function renderOrderFeedback():void{
  orderOverlay.clear();
  const unit=selectedUnits()[0];
  const path=unit&&replicatedWorld.records.get(unit.id)?.waypoints;
  const camera=selectionCamera();
  if(unit&&path&&path.length>1){
    const start=unitScreenCenter(unit,world.grid,camera,flatProjection);
    orderOverlay.moveTo(start.x,start.y);
    const screens=path.map(p=>worldToViewport(p,camera));
    for(const p of screens)orderOverlay.lineTo(p.x,p.y);
    orderOverlay.stroke({color:0xc9bd8f,width:1,alpha:.6});
    for(const p of screens)orderOverlay.circle(p.x,p.y,2).fill({color:0xf2dda3,alpha:.75});
  }
}

function issueAttackOrder(target: GameEntity): void {
  const ids=selectedUnits().map(u=>u.id);if(ids.length)void sendCommand({type:"attack",ids,target:target.id});return;
}

function issueAttackMove(x: number, y: number): void {
  const ids=selectedUnits().map(u=>u.id);if(ids.length)void sendCommand({type:"attack-move",ids,x,y});setMode("select");return;
}






function undoLastBuild(): void {
  void sendCommand({type:"undo-build"});return;
}

function demolishAt(x: number, y: number): void {
  const e=findEntityAt(x,y);if(e?.team==="player"&&e.kind==="building")void sendCommand({type:"demolish",building:e.id});return;
}

function handleLeftClick(clientX:number,clientY:number,additive:boolean,toggle:boolean,behavior:"classic"|"pick"|"order"|"touch"="classic"):void {
  if (paused && mode !== "select") { setStatus("Gra jest wstrzymana — wznowienie odblokuje budowanie i rozkazy."); return; }
  const point = screenToWorld(clientX, clientY);
  const bounds = canvas.getBoundingClientRect();
  const client={x:clientX,y:clientY},screen={x:clientX-bounds.left,y:clientY-bounds.top};
  const entity = findEntityAt(point.x,point.y,screen,behavior==="touch");
  if(lastClick&&lastClick.id!==entity?.id)lastClick=null;

  if (mode === "build") {
    if(selectedBuildItemId&&supportedBuild(selectedBuildItemId)){const v=previewValidation(selectedBuildItemId,point);if(!v.ok){setStatus(v.reason);placementReason=v.reasons.filter(r=>!r.startsWith("Brakuje:")).join(" · ");refreshBuildCosts();return;}void sendCommand(placementCommand(point),additive);}return;
}
  if (mode === "demolish") {
    demolishAt(point.x, point.y);
    return;
  }
  if(mode==="move"||mode==="attack"){
    if(behavior==="pick")return;
    if(mode==="move"){
      const units=selectedUnits(),roof=roofOrderAt(inputBuildings.filter(e=>e.group.visible),units,world.grid,selectionCamera(),screen);
      if(roof){issueGarrison(units,roof.building,roof.point);setMode("select");return;}
    }
    if(mode==="move"&&worldToCell(world.grid,point)?.walkable){issueFormationOrder(point.x,point.y,additive);setMode("select");}
    else if(mode==="attack"&&entity?.team==="enemy"){issueAttackOrder(entity);setMode("select");}
    else setStatus(mode==="move"?"Wskaż dostępny teren.":"Wskaż przeciwnika.");
    return;
  }
  if(mode==="patrol"){
    const ids=selectedUnits().map(u=>u.id);
    if(ids.length&&worldToCell(world.grid,point)?.walkable){void sendCommand({type:"patrol",ids,...point});setMode("select");}
    else setStatus("Wskaż dostępny teren dla patrolu.");
    return;
  }
  if (mode === "attack-move") {
    if(behavior==="pick")return;
    issueAttackMove(point.x, point.y);
    return;
  }

  const units = selectedUnits();
  // Roof orders take precedence over ground projection and the large unit hit radius.
  // Modern LMB remains selection; RMB, classic LMB and touch issue the exact order.
  if(behavior!=="pick"&&!toggle&&!paused){
    const roof=roofOrderAt(inputBuildings.filter(e=>e.group.visible),units,world.grid,selectionCamera(),screen);
    if(roof){
      const otherUnit=entity?.kind==="unit"&&!selectedIds.has(entity.id)&&entity.team==="player";
      const directHit=otherUnit&&pointDistance(screen,unitScreenCenter(entity,world.grid,selectionCamera(),flatProjection))<=Math.max(3,5*zoom);
      if(behavior==="order"||!directHit){issueGarrison(units,roof.building,roof.point);return;}
    }
  }
  if(behavior==="touch"&&entity&&!(lastClick?.id===entity.id&&lastClick.device==="touch")&&
    showTouchTargetChoices(screen,client,entity,toggle))return;
  if(behavior!=="order"&&(behavior==="pick"||entity?.team==="player"&&(entity.kind==="unit"||toggle))){
    if(toggle&&entity?.kind==="building"&&entity.team==="player"&&entity.structureType&&findBuildItem(entity.structureType)){
      selectBuildItem(entity.structureType);
    }else if(entity)selectClickedEntity(entity,behavior==="touch"?false:additive,toggle||behavior!=="touch"&&additive,client,behavior);
    else if(!additive&&!toggle)clearSelection();
    return;
  }
  if (units.length > 0) {
    if (paused) { setStatus("Gra jest wstrzymana — rozkazy są niedostępne."); return; }
    if (entity?.fortificationKind === "moat-plan" && entity.team==="player" && units.some(u=>canWorkMoat(u.unitClass))) {
      issueMoatWork(units, entity, "dig");
      return;
    }
    if (entity?.fortificationKind === "moat" && units.some(u=>canWorkMoat(u.unitClass))) {
      issueMoatWork(units, entity, "fill");
      return;
    }
    if(entity?.team==="player"&&entity.kind==="building"&&canTargetPlatform(units,entity)){
      // Spatial buildings accept only the exact roof target resolved above.
      // Clicking their wall, centre projection or parapet cannot invoke legacy auto-garrison.
      if(spatialBuildingGeometry(entity.structureType,entity.footprintWidth,entity.footprintHeight)?.platforms.length){setStatus("Wskaż wolne miejsce na dachu.");return;}
      issueGarrison(units,entity);return;
    }
    if (entity?.team === "enemy") {
      if(additive&&["wall-high","wall-low"].includes(entity.fortificationKind??"")&&issueGarrison(units,entity))return;
      issueAttackOrder(entity);
      return;
    }
    const ground=worldToCell(world.grid,point);
    if(entity?.team==="player"&&entity.structureType?.startsWith("stockpile")&&ground?.walkable&&ground.structureId===entity.id){issueFormationOrder(point.x,point.y,additive);return;}
    if (!entity) {
      if(worldToCell(world.grid,point)?.walkable)issueFormationOrder(point.x,point.y,additive);
      else setStatus("Teren jest niedostępny.");
      return;
    }
    if(behavior==="order")return;
    if (entity.kind === "building") {
      selectClickedEntity(entity,behavior==="touch"?false:additive,toggle,client,behavior);
      return;
    }
  }

  if(behavior==="order")return;
  if (entity) {
    if(behavior==="touch"&&entity.team!=="player")return;
    selectClickedEntity(entity,behavior==="touch"?false:additive,toggle,client,behavior);
  } else if (!additive && !toggle) {
    clearSelection();
    setStatus("Zaznaczenie wyczyszczone.");
  }
}

function hideSelectionRectangle():void{selectionRect.style.display="none";}

function cancelMapTool(): void {
  if (mode !== "select") { setMode("select"); setStatus("Anulowano aktywny tryb."); }
  else { clearSelection(); setStatus("Zaznaczenie wyczyszczone."); }
}

function showContextGesture(session: PointerSession): void {
  if (pointerSession !== session) return;
  session.moved = true;
  const bounds = viewport.getBoundingClientRect();
  gestureMenu.hidden = false;
  gestureMenu.style.left = (session.startX - bounds.left) + "px";
  gestureMenu.style.top = (session.startY - bounds.top) + "px";
  handleContextMotion(session);
}

function handleContextMotion(session:PointerSession):void{
  const dx=session.lastX-session.startX,dy=session.lastY-session.startY;
  const direction=Math.hypot(dx,dy)<INPUT_THRESHOLDS.contextDirection?undefined:
    Math.abs(dx)>Math.abs(dy)?dx>0?"right":"left":dy>0?"down":"up";
  if(direction===session.direction)return;
  session.direction=direction;
  gestureMenu.dataset.direction=direction??"";
  if(!direction)return;
  const anchor={x:session.startX,y:session.startY};
  if(direction==="up"){rotateCamera(1,anchor);session.nextRotate=performance.now()+700;}
  else if(direction==="right")zoomAt(zoom>.9?.72:zoom>.6?.47:1.15,anchor.x,anchor.y);
  else if(direction==="down")toggleFlatten();
  else toggleHud();
}

function selectClientBox(start: InputPoint, point: InputPoint, additive: boolean): void {
  const bounds = canvas.getBoundingClientRect();
  selectBox({x:start.x-bounds.left,y:start.y-bounds.top},
    {x:point.x-bounds.left,y:point.y-bounds.top},additive,false);
}

function showClientBox(start: InputPoint, point: InputPoint): void {
  const bounds = viewport.getBoundingClientRect();
  selectionRect.style.display = "block";
  selectionRect.style.left = Math.min(start.x, point.x) - bounds.left + "px";
  selectionRect.style.top = Math.min(start.y, point.y) - bounds.top + "px";
  selectionRect.style.width = Math.abs(start.x - point.x) + "px";
  selectionRect.style.height = Math.abs(start.y - point.y) + "px";
}

function queueBuildPreview(point: InputPoint): void { pendingBuildPreview = point; }

function lineType(id: string | null): "wall-high" | "wall-low" | "crenellations" | "moat-plan" | undefined {
  return id === "wall-high" || id === "wall-low" || id === "crenellations" || id === "moat-plan" ? id : undefined;
}

function confirmBuildLine(building: NonNullable<ReturnType<typeof lineType>>, start: InputPoint, end: InputPoint, repeat = false): void {
  const a = start,b = end;
  const points = constructionPattern(world.grid,a,b,buildPattern);
  const invalid = points.map(p=>previewValidation(building,p)).find(v=>!v.ok);
  const tooLong=points.length>BUILD_BATCH_LIMIT;
  const lack = shortageMessage(buildingCost(building)??{},sessionState.players[sessionState.self]!.stock,points.length);
  if (!points.length || invalid || lack || tooLong) {
    setStatus(invalid?.reason || lack || (tooLong?"Plan może mieć maksymalnie "+BUILD_BATCH_LIMIT+" pól.":"Nieprawidłowy przebieg konstrukcji."));
    return;
  }
  void sendCommand({type:"build-line",building,start:a,end:b,atomic:true,pattern:buildPattern},repeat);
}

function setTouchBuild(start: InputPoint, point: InputPoint, line: boolean): void {
  if(line&&touchBuild?.line){
    if(touchLineHandle==="start"){start=point;point=touchBuild.point;}
    else if(touchLineHandle==="end")start=touchBuild.start;
  }
  touchBuild = {start,point,line,worldStart:screenToWorld(start.x,start.y),worldPoint:screenToWorld(point.x,point.y)};
  const confirm = contextContent.querySelector<HTMLButtonElement>("#confirm-touch-build");
  if (confirm) confirm.hidden = false;
  queueBuildPreview(point);
}

function clearTouchBuild(): void {
  touchBuild = null;
  touchLineHandle=null;
  pendingBuildPreview = null;
  const confirm = contextContent.querySelector<HTMLButtonElement>("#confirm-touch-build");
  if (confirm) confirm.hidden = true;
}

function commitTouchBuild(): void {
  if (!touchBuild || mode !== "build") return;
  const {worldStart,worldPoint,line} = touchBuild;
  const building=lineType(selectedBuildItemId);
  if(line&&building){confirmBuildLine(building,worldStart,worldPoint);return;}
  if(!selectedBuildItemId)return;
  const validation=previewValidation(selectedBuildItemId,worldPoint);
  if(!validation.ok){setStatus(validation.reason);return;}
  void sendCommand(placementCommand(worldPoint));
}

function cancelInput(): void {
  const captured = [...touchIds];
  if(pointerSession)captured.push(pointerSession.pointerId);
  pointerSession = null;
  touchGesture.cancel();
  touchIds.clear();
  window.clearTimeout(holdTimer);
  edgePointer = null;
  lastClick=null;
  keysDown.clear();
  hideSelectionRectangle();
  gestureMenu.hidden = true;
  gestureMenu.dataset.direction="";
  for(const id of captured)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
}

function eventPoint(event: PointerEvent): InputPoint { return {x:event.clientX,y:event.clientY}; }

canvas.addEventListener("pointerdown", (event) => {
  if (!dialogOverlay.hidden) return;
  canvas.focus({preventScroll:true});
  const isTouch=event.pointerType==="touch";
  if(isTouch!==lastTouchInput){lastTouchInput=isTouch;setMode(mode);}
  if (isTouch) {
    if(pointerSession)cancelInput();
    edgePointer = null;
    const point = eventPoint(event);
    const intent = mode === "build" ? (lineType(selectedBuildItemId) ? "line" : "build") :
      mode === "select" && mobileBoxMode ? "box" : "map";
    if(intent==="line"&&touchBuild?.line&&!touchGesture.size){
      const startDistance=pointDistance(point,touchBuild.start),endDistance=pointDistance(point,touchBuild.point);
      touchLineHandle=Math.min(startDistance,endDistance)>24?null:startDistance<endDistance?"start":"end";
    }
    touchIds.add(event.pointerId);
    touchGesture.start(event.pointerId,point,performance.now(),intent);
    window.clearTimeout(holdTimer);
    if(touchGesture.size > 1) {
      hideSelectionRectangle();
      clearTouchBuild();
      buildPreviewLayer.visible = false;
    } else {
      holdTimer=window.setTimeout(()=>{
        if(mode !== "select")return;
        const held=touchGesture.hold(event.pointerId);
        if(held){showClientBox(held,held);if(inputSettings.vibration)navigator.vibrate?.(16);}
      },inputSettings.touchHold);
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (touchGesture.size || pointerSession || ![0,1,2].includes(event.button)) return;
  const kind = event.button === 2 ? "context" : event.button === 1 ? "pan" : "select";
  const session: PointerSession = {pointerId:event.pointerId,kind,startX:event.clientX,startY:event.clientY,
    lastX:event.clientX,lastY:event.clientY,moved:false,additive:event.shiftKey,toggle:event.ctrlKey||event.metaKey,startedAt:event.timeStamp};
  pointerSession = session;
  canvas.setPointerCapture(event.pointerId);
  if (kind === "context") holdTimer=window.setTimeout(()=>showContextGesture(session),INPUT_THRESHOLDS.contextHold);
  event.preventDefault();
});

canvas.addEventListener("pointermove", (event) => {
  const point=eventPoint(event);
  if (event.pointerType === "touch") {
    const gesture=touchGesture.move(event.pointerId,point,performance.now(),inputSettings);
    if(!gesture)return;
    window.clearTimeout(holdTimer);
    switch(gesture.kind){
      case "pan": moveCameraBy(gesture.delta.x,gesture.delta.y);break;
      case "pinch":
        zoomAt(zoom*gesture.scale,gesture.from.x,gesture.from.y);
        moveCameraBy(gesture.to.x-gesture.from.x,gesture.to.y-gesture.from.y);
        break;
      case "box": showClientBox(gesture.start,gesture.point);break;
      case "build": case "line":
        if(mode==="build")setTouchBuild(gesture.start,gesture.point,gesture.kind==="line"&&(!!touchLineHandle||pointDistance(gesture.start,gesture.point)>=inputSettings.touchSlop));
        break;
    }
    return;
  }
  if (!pointerSession) {
    if(document.elementFromPoint(point.x,point.y)===canvas)edgePointer=point;
    if(mode === "build"){clearTouchBuild();queueBuildPreview(point);}
    return;
  }
  const session=pointerSession;
  if (session.pointerId !== event.pointerId) return;
  const start={x:session.startX,y:session.startY};
  if(session.kind === "pan")moveCameraBy(point.x-session.lastX,point.y-session.lastY);
  if(session.kind === "select"){
    session.moved ||= pointDistance(start,point)>=INPUT_THRESHOLDS.mouseDrag;
    if(mode==="select"&&session.moved)showClientBox(start,point);
    if(mode==="build")queueBuildPreview(point);
  }
  session.lastX=point.x;session.lastY=point.y;
  if(session.kind==="context"&&session.moved)handleContextMotion(session);
});
canvas.addEventListener("pointerleave", () => {
  edgePointer = null;
  if (!pointerSession && !touchBuild) {pendingBuildPreview=null;buildPreviewLayer.visible=false;}
});

function finishPointer(event: PointerEvent): void {
  const point=eventPoint(event);
  if(event.pointerType==="touch"){
    if(!touchGesture.has(event.pointerId))return;
    const action=touchGesture.end(event.pointerId,point,inputSettings);
    touchIds.delete(event.pointerId);
    window.clearTimeout(holdTimer);
    hideSelectionRectangle();
    if(!action||!dialogOverlay.hidden)return;
    if(action.kind==="rotate"){rotateCamera(action.quarters,action.point);return;}
    if(document.elementFromPoint(point.x,point.y)!==canvas)return;
    switch(action.kind){
      case "box": if(mode==="select")selectClientBox(action.start,point,mobileAddMode);break;
      case "build": case "line":
        if(mode==="build")setTouchBuild(action.start,point,action.kind==="line"&&(!!touchLineHandle||pointDistance(action.start,point)>=inputSettings.touchSlop));
        touchLineHandle=null;
        break;
      case "tap": handleLeftClick(point.x,point.y,mobileQueueMode,mobileAddMode,"touch");break;
    }
    return;
  }
  if (!pointerSession || pointerSession.pointerId !== event.pointerId) return;
  const session = pointerSession;
  const start={x:session.startX,y:session.startY};
  if(mode==="build"&&session.kind==="select")updateBuildPreview(point.x,point.y);
  pointerSession = null;
  window.clearTimeout(holdTimer);
  hideSelectionRectangle();
  gestureMenu.hidden = true;
  if (session.kind === "pan") return;
  if (session.kind === "context") {
    if(session.direction||event.timeStamp-session.startedAt>=INPUT_THRESHOLDS.contextHold||
      pointDistance(point,start)>=INPUT_THRESHOLDS.contextDirection)return;
    if(document.elementFromPoint(point.x,point.y)!==canvas)return;
    if(inputSettings.profile==="modern"&&mode!=="build"&&mode!=="demolish"){
      handleLeftClick(point.x,point.y,event.shiftKey,false,"order");
    }else cancelMapTool();
    return;
  }
  if(document.elementFromPoint(point.x,point.y)!==canvas)return;
  const building=lineType(selectedBuildItemId);
  const moved=session.moved||pointDistance(start,point)>=INPUT_THRESHOLDS.mouseDrag;
  if(mode==="build"&&building&&moved){confirmBuildLine(building,screenToWorld(start.x,start.y),screenToWorld(point.x,point.y),session.additive);return;}
  if (mode==="select"&&moved){selectClientBox(start,point,session.additive);return;}
  if (moved) return;
  handleLeftClick(point.x,point.y,session.additive,session.toggle,inputSettings.profile==="modern"?"pick":"classic");
}
function cancelPointer(event: PointerEvent): void {
  if(touchGesture.has(event.pointerId)||pointerSession?.pointerId===event.pointerId) {
    cancelInput();
    clearTouchBuild();
    buildPreviewLayer.visible=false;
  }
}
canvas.style.touchAction="none";
canvas.addEventListener("pointerup", finishPointer);
canvas.addEventListener("pointercancel", cancelPointer);
canvas.addEventListener("lostpointercapture", cancelPointer);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("pointerdown",event=>{
  if(event.target!==canvas&&event.pointerType==="touch")lastTouchInput=true;
  if(event.pointerType==="touch"&&event.target!==canvas&&touchGesture.size){
    cancelInput();clearTouchBuild();buildPreviewLayer.visible=false;
  }
},true);

function clampCamera(): void {
  const center={x:viewport.clientWidth/2,y:viewport.clientHeight/2};
  const camera=selectionCamera(),focus=viewportToWorld(center,camera);
  const x=Math.max(0,Math.min(world.grid.columns*world.grid.tileWidth,focus.x));
  const y=Math.max(0,Math.min(world.grid.rows*world.grid.tileHeight,focus.y));
  if(x===focus.x&&y===focus.y)return;
  const edge=worldToViewport({x,y},camera);
  worldRoot.position.set(worldRoot.position.x+center.x-edge.x,worldRoot.position.y+center.y-edge.y);
}

function moveCameraBy(x:number,y:number):void{
  worldRoot.position.x+=x;worldRoot.position.y+=y;clampCamera();
}

function rotateCamera(quarters:number,client?:InputPoint):void{
  const bounds=canvas.getBoundingClientRect();
  const anchor=client?{x:client.x-bounds.left,y:client.y-bounds.top}:{x:bounds.width/2,y:bounds.height/2};
  const focus=viewportToWorld(anchor,selectionCamera());
  cameraQuarter=((cameraQuarter+quarters)%4+4)%4;
  applyIsometricCameraTransform();
  const compass=viewport.querySelector<HTMLElement>(".map-compass b");
  if(compass)compass.style.transform="rotate("+cameraQuarter*90+"deg)";
  world.setCameraQuarter(cameraQuarter);
  effulgence.setCameraQuarter(cameraQuarter);
  const projected=worldToViewport(focus,{...selectionCamera(),position:{x:0,y:0}});
  worldRoot.position.set(anchor.x-projected.x,anchor.y-projected.y);
  clampCamera();renderMinimap();
}

function preserveCameraCenter(nextCenter: { x: number; y: number }): void {
  const worldAtCenter = viewportToWorld(lastViewportCenter, {
    position: { x: worldRoot.position.x, y: worldRoot.position.y },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,quarter:cameraQuarter,
  });
  const offset = worldToViewport(worldAtCenter, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,quarter:cameraQuarter,
  });
  worldRoot.position.set(nextCenter.x - offset.x, nextCenter.y - offset.y);
  lastViewportCenter = nextCenter;
}

function zoomAt(nextZoom: number, clientX?: number, clientY?: number): void {
  const clamped = Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, nextZoom));
  if (Math.abs(clamped - zoom) < 0.001) return;
  const rect = canvas.getBoundingClientRect();
  const px = clientX === undefined ? rect.width / 2 : clientX - rect.left;
  const py = clientY === undefined ? rect.height / 2 : clientY - rect.top;
  const focus=viewportToWorld({x:px,y:py},selectionCamera());
  const offset = worldToViewport(focus, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom: clamped,flat:flatProjection,quarter:cameraQuarter,
  });
  zoom = clamped;
  applyIsometricCameraTransform();
  worldRoot.position.set(px - offset.x, py - offset.y);
  clampCamera();
  zoomLabel.textContent = String(Math.round(zoom * 100)) + "%";
  minimapRenderer.renderCamera(currentMinimapCamera(), minimapViewportSize());
}

function centerCamera(): void {
  zoom = 1.0;
  worldRoot.pivot.set(MAP_PIVOT.x, MAP_PIVOT.y);
    applyIsometricCameraTransform();
  lastViewportCenter = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
  const keep=sessionState.entities.find(e=>e.side===sessionState.self&&e.type==="keep");
  if(sessionState.scenario?.id==="battle-ai"){zoom=Math.max(MIN_CAMERA_ZOOM,Math.min(.8,viewport.clientWidth/2300,viewport.clientHeight/1000));applyIsometricCameraTransform();centerCameraOnPoint({x:10000,y:10000});}
  else if(keep){
    const model=spatialBuildingGeometry(keep.type,keep.width??keep.size,keep.height??keep.size);
    const rise=Math.max(0,worldToCell(world.grid,keep)?.elevation??0)*world.grid.heightStep;
    const fit=model&&fitBuildingProjection(model,{width:viewport.clientWidth,height:viewport.clientHeight},flatProjection,rise,MIN_CAMERA_ZOOM);
    if(fit){zoom=fit.zoom;applyIsometricCameraTransform();}
    centerCameraOnPoint(keep);
    if(fit){worldRoot.position.x-=fit.center.x;worldRoot.position.y-=fit.center.y;}
  }else centerCameraOnPoint(MAP_PIVOT);
  zoomLabel.textContent = String(Math.round(zoom * 100)) + "%";
  minimapRenderer.renderCamera(currentMinimapCamera(), minimapViewportSize());
}

function centerCameraOnPoint(point: { x: number; y: number }): void {
  const offset = worldToViewport(point, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,quarter:cameraQuarter,
  });
  worldRoot.position.set(viewport.clientWidth / 2 - offset.x, viewport.clientHeight / 2 - offset.y);
}

function setMobilePanel(panel: "build" | "selected" | "manage" | "map" | null): void {
  if(!hudVisible)return;
  const activePanel = panel ?? "build";
  hud.dataset.mobilePanel = activePanel;
  hud.classList.toggle("mobile-sheet-closed", panel === null);
  const labels = { build: "BUDOWANIE", selected: "ZAZNACZONE OBIEKTY", manage: "ZARZĄDZANIE", map: "MINIMAPA" };
  mobileSheetTitle.textContent = labels[activePanel];
  mobileDock.querySelectorAll<HTMLButtonElement>("[data-mobile-panel]").forEach((button) => {
    const active = panel !== null && button.dataset.mobilePanel === panel;
    button.classList.toggle("active", active);
    button.setAttribute("aria-expanded", String(active));
  });
  if (panel === "selected"){if(mode==="build")setMode("select");renderSelectionPanel();}
  else if (panel === "build") renderBuildCategory();
  renderMinimap();
}

function applyHudVisibility():void {
  const shell=document.querySelector<HTMLElement>("#app")!;
  shell.classList.toggle("hud-hidden",!hudVisible);
  hud.hidden=!hudVisible;
  hudReveal.hidden=hudVisible;
  if(hudVisible&&document.activeElement===hudReveal)hudReveal.blur();
  // Do not CSS-stretch the old drawing buffer after the flex layout changes.
  resizeGameViewport();
}
function toggleHud(): void {
  hudVisible = !hudVisible;
  if(!hudVisible){closeDialog();gestureMenu.hidden=true;}
  applyHudVisibility();
  setStatus(hudVisible ? "HUD został pokazany." : "HUD został ukryty. Alt+Z lub dotknięcie prawego górnego rogu przywraca interfejs.");
}
function resizeGameViewport():void {
  const width=viewport.clientWidth,height=viewport.clientHeight;
  if(!width||!height)return;
  if(width!==app.screen.width||height!==app.screen.height){
    cancelInput();clearTouchBuild();
    preserveCameraCenter({x:width/2,y:height/2});
    app.renderer.resize(width,height);
    effulgence.resize(width,height);
  }
  renderSelectionOverlay();
  renderMinimap();
}

function applyFlattenState(): void {
  const next=flattenLatched||temporaryFlatten;
  if(next!==flatProjection){
    const focus=viewportToWorld({x:viewport.clientWidth/2,y:viewport.clientHeight/2},selectionCamera());
    flatProjection=next;
    applyIsometricCameraTransform();
    centerCameraOnPoint(focus);
  }
  world.setFlattened(next);
  effulgence.setFlat(next);
  document.body.classList.toggle("map-flattened",next);
  renderSelectionOverlay();
  renderMinimap();
}

let tacticalOverlayEnabled = false;
let tacticalOverlayGlyphs: GlyphDisplay[] = [];

function toggleTacticalOverlay(): void {
  tacticalOverlayEnabled = !tacticalOverlayEnabled;
  for (const glyph of tacticalOverlayGlyphs) {
    glyph.parent?.removeChild(glyph);
    glyph.destroy();
  }
  tacticalOverlayGlyphs = [];
  world.layers.terrain.alpha = tacticalOverlayEnabled ? 0.08 : 1;
  world.surface.setAppearance(effulgenceSettings.terrainTexture,tacticalOverlayEnabled);
  world.layers.details.alpha = tacticalOverlayEnabled ? 0.12 : 1;

  if (tacticalOverlayEnabled) {
    for (const mark of buildTacticalOverlay(world.grid, entities)) {
      tacticalOverlayGlyphs.push(addGlyph(world.layers.effects, {
        char: mark.glyph,
        x: mark.x,
        y: mark.y,
        size: mark.size,
        color: mark.color,
        alpha: mark.alpha,
        weight: "bold",
        material: "vfx",
        height: 1
      }));
    }
    setStatus("Schemat twierdzy: mury są podświetlone, a jednopolowe luki oznaczono na czerwono.");
  } else {
    setStatus("Widok mapy przywrócony.");
  }
}

function toggleFlatten(): void {
  flattenLatched = !flattenLatched;
  applyFlattenState();
  setStatus(flattenLatched ? "Widok 2D z góry." : "Widok izometryczny.");
}

function openDialog(title: string, kicker: string, html: string): void {
  cancelInput();
  dialogTitle.textContent = title;
  dialogKicker.textContent = kicker;
  dialogContent.innerHTML = html;hydrateIcons(dialogContent);
  for(const button of dialogContent.querySelectorAll<HTMLButtonElement>("[data-dialog-action]")){const id=({slower:"cmd:minus",faster:"cmd:plus",flatten:"ui:view-flat",hud:"ui:hud-hide",save:"ui:save",load:"ui:load",menu:"ui:exit"} as Record<string,string>)[button.dataset.dialogAction!];if(id){if(["slower","faster"].includes(button.dataset.dialogAction!))button.replaceChildren(createActionIcon(id));else button.prepend(createActionIcon(id));}}
  dialogOverlay.hidden = false;
  document.querySelector<HTMLButtonElement>("#dialog-close")?.focus();
}

function closeDialog(): void {
  const wasOpen=!dialogOverlay.hidden;
  dialogOverlay.hidden = true;
  if(wasOpen)canvas.focus({preventScroll:true});
}

function updateChatLog():void{
  const log=dialogContent.querySelector<HTMLElement>("#match-chat-log");
  if(!log||dialogOverlay.hidden)return;
  const rows=chatMessages.map(message=>{
    const p=document.createElement("p"),name=document.createElement("b");
    name.textContent=message.author+" ";p.append(name,document.createTextNode(message.text));return p;
  });
  log.replaceChildren(...rows);
  log.scrollTop=log.scrollHeight;
}

function openMatchChat():void{
  const chat=gameRuntime.chat;
  if(!chat)return;
  openDialog("CZAT","WIADOMOŚCI MECZU",'<div id="match-chat-log" role="log" aria-live="polite"></div><form id="match-chat-form"><input name="message" aria-label="Wiadomość" maxlength="240" required autocomplete="off"><button type="submit">Wyślij</button><small id="chat-status" role="status"></small></form>');
  chatButton.classList.remove("active");
  updateChatLog();
  const form=dialogContent.querySelector<HTMLFormElement>("#match-chat-form")!,input=form.querySelector("input")!;
  form.onsubmit=event=>{
    event.preventDefault();
    const status=form.querySelector("#chat-status")!,text=input.value.trim();
    if(!text)return;
    if(chat.send(text)){input.value="";status.textContent="";}
    else status.textContent="Czat jest teraz niedostępny.";
  };
  input.focus();
}

function renderReports(): void {
  openDialog("RAPORTY","GOSPODARKA",sessionReports(sessionState));return;
}

function openRanking(): void {
  openDialog("TABELA WYNIKÓW","SIŁA WOJSK I WŁADCY",sessionRanking(sessionState));return;
}

function openDiplomacy(): void {
  openDialog("DYPLOMACJA","FRAKCJE",sessionDiplomacy(sessionState));return;
}

function applyEffulgenceSettings(next: unknown): void {
  effulgenceSettings = normalizeEffulgenceSettings(next);
  effulgence.setSettings(effulgenceSettings);
  world.surface.setAppearance(effulgenceSettings.terrainTexture,tacticalOverlayEnabled);
  try {
    localStorage.setItem(EFFULGENCE_SETTINGS_KEY, JSON.stringify(effulgenceSettings));
  } catch {
    setStatus("Ustawienia obrazu działają do końca tej sesji, ale przeglądarka nie pozwala ich zapisać.");
  }
}

function updateEffulgenceControl(control: HTMLElement): boolean {
  const next = { ...effulgenceSettings };
  if (control.matches("[data-effulgence-density]")) {
    next.density = (control as HTMLSelectElement).value as EffulgenceSettings["density"];
  } else if (control.matches("[data-effulgence-bloom]")) {
    next.bloomIntensity = Number((control as HTMLInputElement).value);
  } else if (control.matches("[data-effulgence-ambient]")) {
    next.terrainAmbient = Number((control as HTMLInputElement).value);
  } else if (control.matches("[data-effulgence-texture]")) {
    next.terrainTexture = Number((control as HTMLInputElement).value);
  } else if (control.matches("[data-effulgence-shimmer]")) {
    next.shimmerEnabled = (control as HTMLInputElement).checked;
  } else {
    return false;
  }

  applyEffulgenceSettings(next);
  const bloomOutput = dialogContent.querySelector<HTMLOutputElement>('[data-effulgence-value="bloom"]');
  const ambientOutput = dialogContent.querySelector<HTMLOutputElement>('[data-effulgence-value="ambient"]');
  if (bloomOutput) bloomOutput.value = `${wholeNumber(effulgenceSettings.bloomIntensity)}%`;
  if (ambientOutput) ambientOutput.value = `${wholeNumber(effulgenceSettings.terrainAmbient)}%`;
  const textureOutput=dialogContent.querySelector<HTMLOutputElement>('[data-effulgence-value="texture"]');
  if(textureOutput)textureOutput.value=wholeNumber(effulgenceSettings.terrainTexture)+"%";
  return true;
}

function setRation(value: number): void {
  if (![0, 0.5, 1, 1.5, 2].includes(value)) return;
  void sendCommand({type:"set-ration",ration:value as typeof hudState.ration});return;
}

function inputOptionsHTML(): string {
  const checkbox=(key:keyof InputSettings,label:string)=>'<label class="dialog-stat"><small>'+label+'</small><input type="checkbox" data-input-setting="'+key+'"'+(inputSettings[key]?' checked':'')+'></label>';
  const range=(key:keyof InputSettings,label:string,min:number,max:number,step:number)=>'<label class="dialog-stat"><small>'+label+'</small><input type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+inputSettings[key]+'" data-input-setting="'+key+'"></label>';
  return '<h3>Sterowanie</h3><div class="dialog-grid"><label class="dialog-stat"><small>PROFIL MYSZY</small><select data-input-setting="profile">'+
    '<option value="classic"'+(inputSettings.profile==="classic"?' selected':'')+'>Klasyczny</option><option value="modern"'+(inputSettings.profile==="modern"?' selected':'')+'>Nowoczesny</option></select></label>'+
    '<label class="dialog-stat"><small>ROLKA MYSZY</small><select data-input-setting="wheel"><option value="zoom"'+(inputSettings.wheel==="zoom"?' selected':'')+'>Powiększenie</option><option value="bookmarks"'+(inputSettings.wheel==="bookmarks"?' selected':'')+'>Pozycje kamery</option></select></label>'+
    checkbox("edgeScroll","PRZESUWANIE KRAWĘDZIOWE")+range("cameraSpeed","SZYBKOŚĆ KAMERY",160,1400,20)+range("zoomSpeed","SZYBKOŚĆ ZOOMU",.25,3,.25)+
    range("touchHold","PRZYTRZYMANIE DOTYKOWE (MS)",200,700,25)+range("touchSlop","PRÓG PRZECIĄGANIA (PX)",8,24,1)+checkbox("touchRotate","OBRÓT DWOMA PALCAMI")+checkbox("vibration","WIBRACJE")+
    '</div><details><summary>Przypisania klawiszy</summary><div class="dialog-grid">'+
    Object.entries(keyboardActions(inputSettings.profile)).map(([key,label])=>'<label class="dialog-stat"><small>'+label+
      ' · '+(key===" "?"Spacja":key)+'</small><input type="text" autocomplete="off" maxlength="10" data-input-key="'+key+'" value="'+(inputSettings.keys[key]??"")+'" placeholder="Domyślny"></label>').join("")+
    '</div></details><div class="dialog-actions"><button type="button" data-reset-input>Przywróć domyślne sterowanie</button></div>';
}

function saveInputSettings(next:InputSettings):void{
  inputSettings=next;
  try{localStorage.setItem(INPUT_SETTINGS_KEY,JSON.stringify(next));}catch{}
  cancelInput();setMode(mode);
}

function openOptions(): void {
  const remote=gameRuntime?.mode==="remote";

  const taxValues: [string, string][] = [
    ["bribe-generous", "Hojna łapówka · +7"], ["bribe-large", "Duża łapówka · +5"],
    ["bribe-small", "Mała łapówka · +3"], ["none", "Brak podatków · +1"],
    ["low", "Niskie podatki · −2"], ["medium", "Średnie podatki · −4"],
    ["high", "Wysokie podatki · −6"], ["heavy", "Uciążliwe podatki · −8"],
    ["extortionate", "Złodziejskie podatki · −12"], ["cruel", "Okrutne podatki · −16"]
  ];
  const rationOptions = RATION_OPTIONS.map(([value, label]) =>
    '<option value="' + value + '"' + (hudState.ration === value ? " selected" : "") + '>' + label + '</option>'
  ).join("");
  const taxOptions = taxValues.map(([value, label]) =>
    '<option value="' + value + '"' + (hudState.tax === value ? " selected" : "") + '>' + label + '</option>'
  ).join("");
  openDialog("OPCJE", "USTAWIENIA ROZGRYWKI I STEROWANIA",
    '<div class="dialog-grid">'+(remote?'<div class="dialog-stat"><small>PRĘDKOŚĆ GRY</small><b>Zegar serwera</b></div>':'<div class="dialog-stat"><small>PRĘDKOŚĆ GRY</small><b id="option-speed">' + wholeNumber(hudState.speed) + '</b><div class="dialog-actions"><button type="button" data-dialog-action="slower">−</button><button type="button" data-dialog-action="faster">＋</button></div></div>') +
    '<div class="dialog-stat"><small>WIDOK</small><b>' + (flattenLatched || temporaryFlatten ? "2D z góry" : "Izometryczny") +
    '</b><div class="dialog-actions"><button type="button" data-dialog-action="flatten">2D / izometria</button><button type="button" data-dialog-action="hud">Ukryj HUD</button></div><small>Powrót: Alt+Z / prawy górny róg na ekranie dotykowym.</small></div></div>' +
    inputOptionsHTML()+'<h3>Renderowanie Effulgence · GPU</h3><div class="effulgence-options">' +
    '<label class="dialog-stat"><small>GĘSTOŚĆ GLIFÓW</small><select data-effulgence-density>' +
    '<option value="small"' + (effulgenceSettings.density === "small" ? " selected" : "") + '>Czytelne · 10×16</option>' +
    '<option value="medium"' + (effulgenceSettings.density === "medium" ? " selected" : "") + '>Szczegółowe · 14×22 (zalecane)</option>' +
    '<option value="large"' + (effulgenceSettings.density === "large" ? " selected" : "") + '>Maksimum · 18×26</option></select></label>' +
    '<label class="dialog-stat"><small>POŚWIATA OGNIA · <output data-effulgence-value="bloom">' + wholeNumber(effulgenceSettings.bloomIntensity) + '%</output></small><input type="range" min="0" max="150" step="5" value="' + effulgenceSettings.bloomIntensity + '" data-effulgence-bloom></label>' +
    '<label class="dialog-stat"><small>JASNOŚĆ TERENU · <output data-effulgence-value="ambient">' + wholeNumber(effulgenceSettings.terrainAmbient) + '%</output></small><input type="range" min="50" max="150" step="5" value="' + effulgenceSettings.terrainAmbient + '" data-effulgence-ambient></label>' +
    '<label class="dialog-stat"><small>FAKTURA TERENU · <output data-effulgence-value="texture">' + wholeNumber(effulgenceSettings.terrainTexture) + '%</output></small><input type="range" min="0" max="100" step="5" value="' + effulgenceSettings.terrainTexture + '" data-effulgence-texture></label>' +
    '<label class="dialog-stat effulgence-toggle"><small>ANIMACJA WODY I DYMU</small><input type="checkbox" data-effulgence-shimmer' + (effulgenceSettings.shimmerEnabled ? ' checked' : '') + '> Włączone</label>' +
    '</div><p class="dialog-note">Każdy znak jest osobnym, pełnokolorowym glifem GPU. Kształt obiektu budują litery i symbole, a jego kontur podkreślają cień, materiał, kierunek światła i wysokość. Gęstość dotyczy maski pojedynczego glifu; kamera nie zamienia znaków na inne symbole. Jasność krajobrazu, poświata ognia i animacja wody oraz dymu są sterowane osobno.</p>' +
    '<label class="dialog-stat"><small>OSTRZEŻENIA W HUD</small><input type="checkbox" data-building-notices'+(showBuildingNotices?' checked':'')+'> Włączone</label><h3>Gospodarka</h3><div class="dialog-grid">' +
    '<label class="dialog-stat"><small>RACJE ŻYWNOŚCIOWE</small><select data-option-ration>' + rationOptions + '</select></label>' +
    '<label class="dialog-stat"><small>PODATKI I ŁAPÓWKI</small><select data-option-tax>' + taxOptions + '</select></label>' +
    '</div><h3>Skróty</h3><div class="dialog-row"><span>LPM</span><b>Wybór / budowa'+(inputSettings.profile==="classic"?' / rozkaz':'')+'</b></div>' +
    '<div class="dialog-row"><span>PPM klik</span><b>'+(inputSettings.profile==="modern"?'Rozkaz':'Anuluj / odznacz')+'</b></div>' +
    '<div class="dialog-row"><span>PPM + gest</span><b>Obrót / spłaszczenie / zoom / HUD</b></div>' +
    '<div class="dialog-row"><span>Spacja · V</span><b>Spłaszczenie · przytrzymaj</b></div>' +
    '<div class="dialog-row"><span>X / C · Z</span><b>Obrót · zoom</b></div>' +
    '<div class="dialog-row"><span>P · + / −</span><b>Pauza · prędkość</b></div>' +
    '<div class="dialog-row"><span>Ctrl+Alt+0–9 / Alt+0–9</span><b>Zapis / skok do kamery</b></div>' +
    '<div class="dialog-row"><span>H G M B N I S</span><b>Skok do kluczowych budynków</b></div>' +
    '<h3>Stan rozgrywki</h3><div class="dialog-actions">' +
    (remote?'':'<button type="button" data-dialog-action="save">ZAPISZ GRĘ</button><button type="button" data-dialog-action="load">WCZYTAJ ZAPIS</button>')+'<button type="button" data-dialog-action="menu">'+(remote?'OPUŚĆ MECZ':'MENU GŁÓWNE')+'</button></div>' +
    '<p class="dialog-note">Zapis jest przechowywany lokalnie w tej przeglądarce. Koszt łapówek nie jest określony — ich premia nie zostanie przyznana bez konfiguracji kosztu.</p>');
}

function runDialogAction(action: string): void {
  if(gameRuntime?.mode==="remote"){if(action==="menu"){if(sessionState?.phase==="finished"||confirm("Opuścić mecz? Oznacza to poddanie."))void gameRuntime.exit();return;}if(action!=="flatten"&&action!=="hud")return;}
  if (action === "slower") changeSessionSpeed(-5);
  else if (action === "faster") changeSessionSpeed(5);
  else if (action === "flatten") {toggleFlatten();closeDialog();return;}
  else if (action === "hud") { closeDialog(); toggleHud(); return; }
  else if (action === "save") { saveGame(); return; }
  else if (action === "load") { loadGame(); return; }
  else if(action==="menu"){if(window.confirm("Wrócić do menu? Niezapisane postępy zostaną utracone."))window.location.reload();return;}
  const speedLabel = document.querySelector<HTMLElement>("#option-speed");
  if (speedLabel) speedLabel.textContent = wholeNumber(hudState.speed);
}


const minimapRenderer = new MinimapRenderer(minimap, minimapGrid, minimapActors, minimapCamera);
function currentMinimapCamera() {
  return { position: { x: worldRoot.position.x, y: worldRoot.position.y }, pivot: MAP_PIVOT, zoom,flat:flatProjection,quarter:cameraQuarter };
}
function minimapViewportSize() {
  return { width: viewport.clientWidth, height: viewport.clientHeight };
}

function invalidateTerrainVisuals():void {
  minimapRenderer.invalidateTerrain();
  world.surface.invalidateTerrain();
}
function renderMinimap(terrainChanged = false): void {
  if (terrainChanged) invalidateTerrainVisuals();
  world.surface.refresh(entities);
  minimapRenderer.render(world.grid, entities.filter(e=>e.group.visible), sessionState.civilians, selectedIds,
    currentMinimapCamera(), minimapViewportSize(), sessionState.players[sessionState.self]?.economy?.report?.campfire??{x:0,y:0});
}

function moveCameraFromMinimap(clientX: number, clientY: number): void {
  const point = minimapRenderer.pointAt(clientX, clientY);
  if (!point) return;
  centerCameraOnPoint(point);
  // Dragging the camera changes only the viewport overlay, not terrain or actors.
  minimapRenderer.renderCamera(currentMinimapCamera(), minimapViewportSize());
}

minimap.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  minimapPointerId = event.pointerId;
  minimap.setPointerCapture(event.pointerId);
  moveCameraFromMinimap(event.clientX, event.clientY);
  event.preventDefault();
});
minimap.addEventListener("pointermove", (event) => {
  if (minimapPointerId === event.pointerId) moveCameraFromMinimap(event.clientX, event.clientY);
});
minimap.addEventListener("pointerup", (event) => {
  if (minimapPointerId === event.pointerId) minimapPointerId = null;
});
minimap.addEventListener("pointercancel", () => { minimapPointerId = null; });
minimap.addEventListener("contextmenu", (event) => event.preventDefault());

function saveControlGroup(number:number,extend=false):void{
  const units = selectedUnits();
  if (units.length === 0) return;
  controlGroups.set(number,[...new Set([...(extend?controlGroups.get(number)??[]:[]),...units.map(unit=>unit.id)])]);
  setStatus(`Zapisano grupę ${number}: ${units.length} jednostek. Użyj klawisza ${number}, aby ją wybrać.`);
}

function selectControlGroup(number: number): void {
  const ids = controlGroups.get(number);
  if (!ids) return;
  const now = performance.now();
  const doublePress = lastSelectedGroupKey?.number === number && now - lastSelectedGroupKey.at < 360;
  lastSelectedGroupKey = { number, at: now };
  const group = entities.filter((entity) => ids.includes(entity.id) && entity.health > 0);
  replaceSelection(group);
  if (doublePress && group.length > 0) {
    const center = group.reduce((point, entity) => ({
      x: point.x + entity.x / group.length,
      y: point.y + entity.y / group.length
    }), { x: 0, y: 0 });
    centerCameraOnPoint(center);
    setStatus("Wybrano i wyśrodkowano kamerę na grupie " + number + " (" + group.length + " obiektów).");
  } else {
    setStatus("Wybrano grupę " + number + ": " + group.length + " obiektów. Dwukrotne naciśnięcie wyśrodkuje kamerę.");
  }
}

function openControlGroups():void{
  const rows=Array.from({length:10},(_,i)=>'<div class="dialog-row"><b>'+i+' · '+(controlGroups.get(i)?.length??0)+'</b><button type="button" data-load-group="'+i+'">Wybierz</button><button type="button" data-save-group="'+i+'">Zapisz</button></div>');
  openDialog("GRUPY","ZAZNACZENIE",rows.join(""));
  for(const button of dialogContent.querySelectorAll<HTMLButtonElement>("[data-load-group]")){
    button.disabled=!(controlGroups.get(Number(button.dataset.loadGroup))?.length);
    button.onclick=()=>{selectControlGroup(Number(button.dataset.loadGroup));closeDialog();};
  }
  for(const button of dialogContent.querySelectorAll<HTMLButtonElement>("[data-save-group]")){
    button.onclick=()=>{saveControlGroup(Number(button.dataset.saveGroup));openControlGroups();};
  }
}

mobileDock.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const action=target.closest<HTMLButtonElement>("[data-mobile-input]");
  if(action){
    if(action.dataset.mobileInput==="add"){mobileAddMode=!mobileAddMode;action.setAttribute("aria-pressed",String(mobileAddMode));}
    if(action.dataset.mobileInput==="queue"){mobileQueueMode=!mobileQueueMode;action.setAttribute("aria-pressed",String(mobileQueueMode));}
    return;
  }
  const panButton = target.closest<HTMLButtonElement>("#mobile-pan-toggle");
  if (panButton) {
    mobileBoxMode = !mobileBoxMode;
    mobilePanToggle.setAttribute("aria-pressed",String(mobileBoxMode));
    mobilePanToggle.classList.toggle("active",mobileBoxMode);
    setStatus(mobileBoxMode?"Przeciągnij, aby zaznaczyć jednostki.":"Przeciągnij mapę lub przytrzymaj palec, aby zaznaczyć obszar.");
    return;
  }
  const panelButton = target.closest<HTMLButtonElement>("[data-mobile-panel]");
  const panel = panelButton?.dataset.mobilePanel;
  if (panel === "build" || panel === "selected" || panel === "manage" || panel === "map") {
    const alreadyOpen = !hud.classList.contains("mobile-sheet-closed") && hud.dataset.mobilePanel === panel;
    setMobilePanel(alreadyOpen ? null : panel);
  }
});
mobileSheetClose.addEventListener("click", () => setMobilePanel(null));
showPlanned.addEventListener("change", () => {
  buildPage = 0;
  renderBuildCategory();
});
for (const [button, step] of [[buildPrevious, -1], [buildNext, 1]] as const) {
  button.addEventListener("click", () => {
    buildPage += step;
    renderBuildCategory();
    if (button.disabled) (step === 1 ? buildPrevious : buildNext).focus();
  });
}
const catalogObserver = new ResizeObserver(() => {
  if (contextContent.classList.contains("build-catalog") && contextContent.clientWidth > 0) renderBuildCategory();
});
catalogObserver.observe(contextContent);

document.querySelectorAll<HTMLButtonElement>("[data-category]").forEach((button) => {
  button.addEventListener("click", () => {
    if(mode==="build")setMode("select");
    activeCategoryId = button.dataset.category ?? "castle";
    buildPage = 0;
    selectedBuildItemId = null;
    clearSelection();
    document.querySelectorAll<HTMLButtonElement>("[data-category]").forEach((dial) => {
      const active = dial.dataset.category === activeCategoryId;
      dial.classList.toggle("active", active);
      dial.setAttribute("aria-pressed", String(active));
    });
    renderBuildCategory();
  });
});
document.querySelector<HTMLButtonElement>("#context-clear")?.addEventListener("click", () => {
  if (compactControlLayout.matches) setMobilePanel("build");
  clearSelection();
  selectedBuildItemId = null;
  renderBuildCategory();
});
document.querySelector<HTMLButtonElement>("#undo-button")?.addEventListener("click", undoLastBuild);
document.querySelector<HTMLButtonElement>("#demolish-button")?.addEventListener("click", () => {
  setMode(mode === "demolish" ? "select" : "demolish");
  setStatus(mode === "demolish" ? "Wskaż własną wieżę do burzenia. Zwrot 50% znanych kosztów." : "Anulowano tryb burzenia.");
});
document.querySelector<HTMLButtonElement>("#rank-button")?.addEventListener("click", openRanking);
document.querySelector<HTMLButtonElement>("#diplomacy-button")?.addEventListener("click", openDiplomacy);
document.querySelector<HTMLButtonElement>("#options-button")?.addEventListener("click", openOptions);
chatButton.addEventListener("click",openMatchChat);
document.querySelector<HTMLButtonElement>("#book-button")?.addEventListener("click", renderReports);
document.querySelector<HTMLButtonElement>("#hud-reveal")?.addEventListener("click", toggleHud);
document.querySelector<HTMLButtonElement>("#zoom-in")?.addEventListener("click", () => zoomAt(zoom * 1.18));
document.querySelector<HTMLButtonElement>("#zoom-out")?.addEventListener("click", () => zoomAt(zoom / 1.18));
document.querySelector<HTMLButtonElement>("#reset-camera")?.addEventListener("click", centerCamera);
document.querySelector("#rotate-camera")?.addEventListener("click",()=>rotateCamera(1));
document.querySelector("#flatten-camera")?.addEventListener("click",toggleFlatten);
document.querySelector("#hide-camera-hud")?.addEventListener("click",toggleHud);
document.querySelector("#lord-camera")?.addEventListener("click",centerOnLord);
document.querySelector<HTMLButtonElement>("#dialog-close")?.addEventListener("click", closeDialog);
dialogOverlay.addEventListener("click", (event) => {
  if (event.target === dialogOverlay) closeDialog();
});
dialogContent.addEventListener("click", (event) => {
  if((event.target as HTMLElement).closest("[data-reset-input]")){saveInputSettings(DEFAULT_INPUT_SETTINGS);openOptions();return;}
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-dialog-action]");
  if (button) runDialogAction(button.dataset.dialogAction ?? "");
});
dialogContent.addEventListener("input", (event) => {
  updateEffulgenceControl(event.target as HTMLElement);
});
dialogContent.addEventListener("change", (event) => {
  const control = event.target as HTMLSelectElement | HTMLInputElement;
  const action=control.dataset.inputKey;
  if(action){
    const value=control.value.toLowerCase().trim(),keys={...inputSettings.keys,[action]:value};
    if(!value)delete keys[action];
    const next=normalizeInputSettings({...inputSettings,keys});
    if(value&&next.keys[action]!==value){control.setCustomValidity("Klawisz jest zajęty lub niedostępny.");control.reportValidity();control.value=inputSettings.keys[action]??"";control.setCustomValidity("");return;}
    saveInputSettings(next);return;
  }
  const key=control.dataset.inputSetting;
  if(key){const value=control instanceof HTMLInputElement?(control.type==="checkbox"?control.checked:control.valueAsNumber):control.value;
    saveInputSettings(normalizeInputSettings({...inputSettings,[key]:value}));if(key==="profile")openOptions();return;}

  if(control.matches("[data-building-notices]")){showBuildingNotices=(control as HTMLInputElement).checked;try{localStorage.setItem("dominium.hud.building-notices",showBuildingNotices?"1":"0");}catch{}updateBuildingNotices(sessionState);return;}
  if (updateEffulgenceControl(control)) return;
  if (control.matches("[data-option-ration]")) {
    setRation(Number(control.value));
  } else if (control.matches("[data-option-tax]")) {
    if (control.value in TAX_RULES) {
      void sendCommand({type:"set-tax",tax:control.value as typeof hudState.tax});return;
}
  }
});


function togglePause(): void {

    if(!gameRuntime.pause){setStatus("Czas meczu kontroluje serwer.");return;}
    applySessionSnapshot(gameRuntime.pause(!paused));
    const button=document.querySelector<HTMLButtonElement>("#pause-button");if(button){button.querySelector("span")?.replaceChildren(createActionIcon(paused?"cmd:play":"cmd:pause"));const small=button.querySelector("small");if(small)small.textContent=paused?"WZNÓW":"PAUZA";button.classList.toggle("paused",paused);}
    updateSelection();setStatus(paused?"Symulacja zatrzymana.":"Symulacja wznowiona.");return;

}
document.querySelector<HTMLButtonElement>("#pause-button")?.addEventListener("click", togglePause);

function changeSessionSpeed(delta:number):void{if(gameRuntime?.speed)hudState.speed=gameRuntime.speed(hudState.speed+delta);updateSpeedLabel();}
function updateSpeedLabel(): void {
  const label = document.querySelector<HTMLElement>("#speed-value");
  if (label) label.textContent = wholeNumber(hudState.speed);
  const optionSpeed = document.querySelector<HTMLElement>("#option-speed");
  if (optionSpeed) optionSpeed.textContent = wholeNumber(hudState.speed);
}
document.querySelector<HTMLButtonElement>("#speed-down")?.addEventListener("click", () => {
  changeSessionSpeed(-5);
  setStatus(`Prędkość symulacji: ${wholeNumber(hudState.speed)}.`);
});
document.querySelector<HTMLButtonElement>("#speed-up")?.addEventListener("click", () => {
  changeSessionSpeed(5);
  setStatus(`Prędkość symulacji: ${wholeNumber(hudState.speed)}.`);
});


function captureCamera(): CameraState {
  return { x: worldRoot.position.x, y: worldRoot.position.y, zoom, rotation: cameraQuarter,center:viewportToWorld({x:viewport.clientWidth/2,y:viewport.clientHeight/2},selectionCamera()) };
}

function restoreCamera(bookmark: CameraState): void {
  rotateCamera(bookmark.rotation-cameraQuarter);
  zoom = Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, bookmark.zoom));
  applyIsometricCameraTransform();
  const center=bookmark.center??viewportToWorld({x:viewport.clientWidth/2,y:viewport.clientHeight/2},{position:{x:bookmark.x,y:bookmark.y},pivot:MAP_PIVOT,zoom});
  centerCameraOnPoint(center);
  zoomLabel.textContent = Math.round(zoom * 100) + "%";
  renderMinimap();
}




function saveGame(): void {
  if(!gameRuntime.save){setStatus("Mecz sieciowy nie używa lokalnego zapisu.");return;}try{gameRuntime.save();closeDialog();setStatus("Zapisano stan wspólnego silnika.");}catch(error){setStatus(error instanceof Error?error.message:"Błąd zapisu.");}return;
}

function loadGame(): void {
  if(!gameRuntime.load){setStatus("Mecz sieciowy nie używa lokalnego zapisu.");return;}if(sessionBusy){setStatus("Najpierw zakończ oczekujące rozkazy.");return;}try{const snapshot=gameRuntime.load();sessionEpoch++;sessionState=snapshot;sessionFinished=false;controlGroups.clear();sessionPanelKey="";selectedIds.clear();replicatedWorld!.reset(snapshot.scenario?createScenarioGrid(snapshot.scenario):undefined);applySessionSnapshot(snapshot);centerCamera();closeDialog();setStatus("Wczytano wspólną sesję.");}catch(error){setStatus(error instanceof Error?error.message:"Błąd zapisu.");}return;
}

function saveCameraBookmark(number: number): void {
  cameraBookmarks.set(number, captureCamera());
  setStatus("Zapisano pozycję kamery " + number + ".");
}

function jumpCameraBookmark(number: number): void {
  const bookmark = cameraBookmarks.get(number);
  if (!bookmark) { setStatus("Nie zapisano pozycji kamery " + number + "."); return; }
  restoreCamera(bookmark);
  setStatus("Przywrócono pozycję kamery " + number + ".");
}

function jumpToBuilding(key: string): void {
  if (keysDown.has("shift")) {
    if (!lastCameraBeforeJump) { setStatus("Brak wcześniejszej zakładki kamery."); return; }
    const previous = lastCameraBeforeJump;
    lastCameraBeforeJump = null;
    restoreCamera(previous);
    setStatus("Powrót do poprzedniego widoku.");
    return;
  }
  const ids: Record<string, string> = {
    h: "keep", g: "storehouse", b: "barracks", m: "market",
    n: "mercenary-camp", i: "engineer-guild", s: "signpost"
  };
  const id = ids[key];
  const entity = entities.find((candidate) =>
    candidate.team==="player" && (candidate.structureType === (id==="storehouse"?"granary":id) || candidate.id === id || (id === "mercenary-camp" && candidate.id.startsWith("mercenary-camp-")))
  );
  if (!entity) {
    setStatus("Brak obiektu dla skrótu " + key.toUpperCase() + " w obecnym prototypie.");
    return;
  }
  lastCameraBeforeJump = captureCamera();
  centerCameraOnPoint(entity);
  replaceSelection([entity]);
  setStatus("Wyśrodkowano kamerę na: " + entity.name + ".");
}

function centerOnLord():void{
  const lord=entities.find(e=>e.team==="player"&&e.lordSide==="player");
  if(lord)centerCameraOnPoint(lord);
}

window.addEventListener("keydown", (event) => {
  const physical=event.key.toLowerCase();
  const key=event.altKey||event.ctrlKey||event.metaKey?physical:remapKey(inputSettings,physical);
  if (physical === "escape" && !dialogOverlay.hidden) {
    event.preventDefault();
    closeDialog();
    return;
  }
  if (!dialogOverlay.hidden) return;
  if(!key)return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable||target.closest("input,textarea,select")||
    target.closest("button")&&[" ","enter","tab"].includes(key))) return;
  if(key==="z"&&event.altKey&&!event.ctrlKey&&!event.repeat){event.preventDefault();toggleHud();return;}
  const digit=/^(?:Digit|Numpad)([0-9])$/.exec(event.code)?.[1]??(/^[0-9]$/.test(physical)?physical:undefined);
  if(event.metaKey || (event.ctrlKey||event.altKey)&&digit===undefined)return;
  const modern=inputSettings.profile==="modern";
  if(key==="enter"&&gameRuntime.chat&&!event.repeat){event.preventDefault();openMatchChat();return;}
  const numberKey = digit!==undefined;

  if (event.ctrlKey && event.altKey && numberKey) {
    saveCameraBookmark(Number(digit));
    event.preventDefault();
    return;
  }
  if (event.altKey && !event.ctrlKey && numberKey) {
    jumpCameraBookmark(Number(digit));
    event.preventDefault();
    return;
  }
  if (event.ctrlKey && numberKey) {
    if(!event.repeat)saveControlGroup(Number(digit),event.shiftKey);
    event.preventDefault();
    return;
  }
  if (!event.ctrlKey && !event.altKey && !event.metaKey && numberKey) {
    if(!event.repeat)selectControlGroup(Number(digit));
    return;
  }

  if (key === " " && !event.repeat) toggleFlatten();
  if (key==="f"&&!event.repeat)toggleTacticalOverlay();
  if(!event.repeat){
    if(key===(modern?"q":"x"))rotateCamera(-1);
    if(key===(modern?"e":"c"))rotateCamera(1);
    if(key==="f7"&&event.shiftKey&&selectedUnits().length){event.preventDefault();setMode("patrol");}
    if(key==="l")centerOnLord();
    const ids=selectedUnits().map(unit=>unit.id);
    if(key==="backspace"&&ids.length){event.preventDefault();void sendCommand({type:"stop",ids});}
    const stance=key===(modern?"r":"q")?"stand-ground":key===(modern?"t":"w")?"defensive":key===(modern?"y":"e")?"aggressive":null;
    if(stance&&ids.length)void sendCommand({type:"stance",ids,stance});
  }
  if (key === "v" && !event.repeat) {
    temporaryFlatten = true;
    applyFlattenState();
  }
  keysDown.add(key);
  if (key === "p" && !event.repeat) togglePause();
  if (!event.repeat&&key === "z") zoomAt(modern?zoom/1.18:zoom<.9?1.15:.62);
  if (!event.repeat&&modern&&key === "x") zoomAt(zoom*1.18);
  if ((gameRuntime.mode==="local") && (key === "+" || key === "=" || key === "add") && !event.repeat) {
    changeSessionSpeed(5);
    setStatus("Prędkość symulacji: " + wholeNumber(hudState.speed) + ".");
  }
  if ((gameRuntime.mode==="local") && (key === "-" || key === "subtract") && !event.repeat) {
    changeSessionSpeed(-5);
    setStatus("Prędkość symulacji: " + wholeNumber(hudState.speed) + ".");
  }
  if (["h","g","m","b","n","i",...(modern?[]:["s"])].includes(key)) {
    jumpToBuilding(key);
  }
  if (key === "escape") {
    if (!dialogOverlay.hidden) closeDialog();
    else {cancelInput();cancelMapTool();}
  }

  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)||key!==physical) event.preventDefault();
});
window.addEventListener("keyup", (event) => {
  const key = remapKey(inputSettings,event.key.toLowerCase());
  keysDown.delete(key);
  if (key === "v" && temporaryFlatten) {
    temporaryFlatten = false;
    applyFlattenState();
  }
});
window.addEventListener("blur", () => {
  cancelInput();clearTouchBuild();
  if (temporaryFlatten) {
    temporaryFlatten = false;
    applyFlattenState();
  }
});
window.addEventListener("pointermove", (event) => {
  if (event.pointerType==="touch"||event.target!==canvas||pointerSession||!dialogOverlay.hidden) {
    edgePointer = null;
    return;
  }
  edgePointer = { x: event.clientX, y: event.clientY };
});
window.addEventListener("pointerup", (event) => {
  const rect = viewport.getBoundingClientRect();
  const insideMap = event.pointerType!=="touch"&&event.target===canvas&&
    event.clientX >= rect.left && event.clientX <= rect.right &&
    event.clientY >= rect.top && event.clientY <= rect.bottom;
  edgePointer = insideMap && event.button === 0
    ? { x: event.clientX, y: event.clientY }
    : null;
});

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  if(!event.deltaY||!dialogOverlay.hidden)return;
  if(inputSettings.wheel==="bookmarks"){
    const positions=[...cameraBookmarks.keys()].sort((a,b)=>a-b);
    if(positions.length){wheelBookmark=(wheelBookmark+(event.deltaY>0?1:positions.length-1)+positions.length)%positions.length;jumpCameraBookmark(positions[wheelBookmark]!);}
    return;
  }
  const normalized=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1);
  zoomAt(zoom*Math.exp(-Math.max(-120,Math.min(120,normalized))*.0018*inputSettings.zoomSpeed),event.clientX,event.clientY);
}, { passive: false });


function issueMoatWork(units: GameEntity[], target: GameEntity, mode: "dig" | "fill"): void {
 void sendCommand({type:"moat",ids:units.map(u=>u.id),building:target.id,mode});return;
}



function syncFireVisuals(): void {
  if (fireSystem.cells.size === 0 && fireVisuals.size === 0) return;
  const active = new Set<string>();
  for (const fire of fireCells(fireSystem)) {
    const key = fire.col + "," + fire.row;
    active.add(key);
    let glyph = fireVisuals.get(key);
    if (!glyph) {
      const point = worldPositionForCell(world.grid, fire.col, fire.row);
      if (!point) continue;
      glyph = addGlyph(world.layers.effects, {
        char: "*",
        x: point.x,
        y: point.y,
        size: 27,
        color: "#e99a55",
        alpha: 0.85,
        weight: "bold",
        material: "vfx",
        emissive: 1.4,
        emissiveColor: "#ff793d",
        animated: true,
        entityId: "fire:" + key
      });
      fireVisuals.set(key, glyph);
    }
    glyph.alpha = 0.5 + fire.intensity / 200;
  }
  for (const [key, glyph] of fireVisuals) {
    if (active.has(key)) continue;
    glyph.destroy();
    fireVisuals.delete(key);
  }
}

function issueGarrison(units:GameEntity[],building:GameEntity,point?:{x:number;y:number}):boolean{
 void sendCommand({type:"garrison",ids:units.map(u=>u.id),building:building.id,...(point?{point}:{})});return true;
}
function panCamera(deltaSeconds: number): void {
  if(!dialogOverlay.hidden||document.hidden)return;
  const speed = inputSettings.cameraSpeed * deltaSeconds;
  const modern=inputSettings.profile==="modern";
  let dx = 0;
  let dy = 0;
  if (keysDown.has("arrowleft")||modern&&keysDown.has("a")) dx += 1;
  if (keysDown.has("arrowright")||modern&&keysDown.has("d")) dx -= 1;
  if (keysDown.has("arrowup")||modern&&keysDown.has("w")) dy += 1;
  if (keysDown.has("arrowdown")||modern&&keysDown.has("s")) dy -= 1;
  if (edgePointer&&inputSettings.edgeScroll&&!pointerSession&&!touchGesture.size) {
    const rect=viewport.getBoundingClientRect(),edge=INPUT_THRESHOLDS.edge;
    const strength=(distance:number)=>Math.max(0,Math.min(1,1-distance/edge));
    if(document.elementFromPoint(edgePointer.x,edgePointer.y)===canvas){
      dx+=strength(edgePointer.x-rect.left)-strength(rect.right-edgePointer.x);
      dy+=strength(edgePointer.y-rect.top)-strength(rect.bottom-edgePointer.y);
    }
  }
  if (dx || dy) {
    const length=Math.max(1,Math.hypot(dx,dy));
    moveCameraBy(dx/length*speed,dy/length*speed);
  }
}

app.ticker.add((ticker) => {
  const deltaSeconds = Math.min(ticker.deltaMS / 1000, 0.05);
  // Camera navigation remains available during pause; simulation and unit motion do not.
  panCamera(deltaSeconds);
  const context=pointerSession;
  if(context?.direction==="up"&&context.nextRotate&&performance.now()>=context.nextRotate){
    rotateCamera(1,{x:context.startX,y:context.startY});context.nextRotate=performance.now()+700;
  }
  if(pendingBuildPreview){const point=pendingBuildPreview;pendingBuildPreview=null;updateBuildPreview(point.x,point.y);}
  minimapRefresh += ticker.deltaMS / 1000;
  if (minimapRefresh >= 0.15) {
    minimapRefresh = 0;
    renderMinimap();
  }
  replicatedWorld?.interpolate(deltaSeconds,flatProjection,cameraQuarter);
  effulgence.update(performance.now() / 1000);
  effulgence.render();
  renderSelectionOverlay();
  renderOrderFeedback();
});

setMode("select");
setResources();
updateSpeedLabel();
centerCamera();
updateSelection();
const initialMonth = document.querySelector<HTMLElement>("#month-value");
const initialPopulation = document.querySelector<HTMLElement>("#population-value");
const initialPopularity = document.querySelector<HTMLElement>("#popularity-value");
if (initialMonth) initialMonth.textContent = `M${hudState.month}`;
if (initialPopulation) initialPopulation.textContent = `${hudState.population}/${hudState.housing}`;
if (initialPopularity) initialPopularity.textContent = wholeNumber(hudState.popularity);
renderBuildCategory();
renderMinimap();
updateScribe();
const viewportObserver=new ResizeObserver(resizeGameViewport);
viewportObserver.observe(viewport);
window.addEventListener("resize",resizeGameViewport);
document.addEventListener("visibilitychange",()=>{if(document.hidden){cancelInput();clearTouchBuild();}});
document.addEventListener("focusin",event=>{
  if(event.target instanceof HTMLElement&&event.target.matches("input,textarea,select,[contenteditable=true]"))cancelInput();
});
minimap.addEventListener("lostpointercapture",()=>{minimapPointerId=null;});

/** The original renderer/UI consumes server snapshots instead of running the local hudState. */
let sessionBusy=false,sessionPolling=false,sessionEpoch=0,sessionPanelKey="",sessionFinished=false;
let commandTail:Promise<void>=Promise.resolve(),pendingCommands=0;
let pendingPlacement=false;
let campfireLabel:GlyphDisplay|undefined;
const campfireViews=new Map<string,{outline:Graphics;glyph:GlyphDisplay;x:number;y:number}>();
function renderCampfire(snapshot:MatchSnapshot):void{
 const p=snapshot.players[snapshot.self],report=p?.economy?.report;
 const keeps=snapshot.entities.filter(e=>e.type==="keep"&&e.hp>0&&e.campfire);
 const active=new Set(keeps.map(e=>e.id));
 const legacy=snapshot.entities.find(e=>e.type==="keep"&&e.side===snapshot.self&&e.hp>0&&!e.campfire);
 if(legacy&&report&&!p?.eliminated)active.add("legacy-"+legacy.id);
 for(const [id,view] of campfireViews)if(!active.has(id)){view.outline.destroy();view.glyph.destroy();campfireViews.delete(id);}
 for(const keep of keeps){
  const {x,y}=keep.campfire!;
  let view=campfireViews.get(keep.id);
  if(!view){
    const outline=new Graphics();
    outline.label="keep-campfire:"+keep.id;
    outline.rect(-world.grid.tileWidth,-world.grid.tileHeight,world.grid.tileWidth*2,world.grid.tileHeight*2).fill({color:0x73502d,alpha:.22}).stroke({color:keep.side===snapshot.self?0xc7b58c:0xa9796d,alpha:.78,width:1.2});
    world.layers.details.addChild(outline);
    const glyph=addGlyph(world.layers.details,{char:"♨",x,y,size:35,color:"#d1b16e",material:"vfx",emissive:1.35,emissiveColor:"#c77943",animated:true});
    view={outline,glyph,x,y};campfireViews.set(keep.id,view);
  }
  view.outline.position.set(x,y);view.glyph.position.set(x,y);view.x=x;view.y=y;
 }
 const ownKeep=snapshot.entities.find(e=>e.type==="keep"&&e.side===snapshot.self&&e.hp>0);
 if(!report||p?.eliminated||!ownKeep){campfireLabel?.destroy();campfireLabel=undefined;return;}
 const {x,y}=report.campfire;
 // Legacy saves with an already built-up courtyard retain their former fire.
 if(!ownKeep.campfire){
   const id="legacy-"+ownKeep.id;active.add(id);
   if(!campfireViews.has(id)){
     const outline=new Graphics();world.layers.details.addChild(outline);
     const glyph=addGlyph(world.layers.details,{char:"♨",x,y,size:35,color:"#d1b16e",material:"vfx",emissive:1.35,emissiveColor:"#c77943",animated:true});
     campfireViews.set(id,{outline,glyph,x,y});
   }
 }
 if(!campfireLabel)campfireLabel=addGlyph(world.layers.details,{char:"",x,y:y+39,size:13,color:"#9aa36d",weight:"bold"});
 campfireLabel.position.set(x,y+39);
 campfireLabel.text=report.unemployed+" · "+Math.floor(report.spawnProgress*100)+"%";
}
function applySessionSnapshot(snapshot:MatchSnapshot):void{
 if(snapshot.tick<sessionState.tick&&snapshot.phase!=="finished")return;
 sessionState=snapshot;updateBuildingNotices(snapshot);const p=snapshot.players[snapshot.self]!;
 restoreFireSystem(fireSystem,world.grid,snapshot.fires??[]);syncFireVisuals();
 const changed=replicatedWorld!.apply(snapshot);
 inputUnitIndex=new CombatSpatialIndex(entities);
 if(changed)inputBuildings=entities.filter(e=>e.kind==="building");
 hudState.gold=p.stock.gold;hudState.wood=p.stock.wood;hudState.stone=p.stock.stone;hudState.food=foodTotal(p.stock);
 hudState.population=p.population;hudState.housing=p.housing;hudState.unemployed=p.population-p.employed;
 hudState.month=p.month;hudState.popularity=p.popularity;if(p.economy){hudState.tax=p.economy.tax;hudState.ration=p.economy.ration;}
 renderCivilianViews(snapshot.civilians??[]);renderCampfire(snapshot);
 paused=snapshot.paused||snapshot.phase==="finished"||!!p.eliminated;
 setResources();refreshBuildCosts();
 for(const [id,n] of [["iron",p.stock.iron],["pitch",p.stock.pitch],["idle",p.population-p.employed]] as const){const el=document.querySelector<HTMLElement>("#"+id+"-value");if(el)el.textContent=wholeStock(n);}
 const month=document.querySelector<HTMLElement>("#month-value"),population=document.querySelector<HTMLElement>("#population-value");
 if(month)month.textContent="M"+hudState.month;
 const popularity=document.querySelector<HTMLElement>("#popularity-value");if(popularity)popularity.textContent=wholeNumber(p.popularity);if(population)population.textContent=p.population+"/"+p.housing;
 for(const id of selectedIds)if(!replicatedWorld!.records.has(id))selectedIds.delete(id);
  if(changed)for(const [number,ids] of controlGroups)controlGroups.set(number,ids.filter(id=>replicatedWorld.records.has(id)));
 if(changed){selectionOverlay.setSelection(allSelected());invalidateTerrainVisuals();renderMinimap();}
 const selection=allSelected();
 // Keep buttons stable while stock/health changes every server tick. Only rebuild on
 // changes to actual available actions; update the health meter in-place.
 const key=JSON.stringify([selection.map(e=>{
   const r=replicatedWorld!.records.get(e.id),rule=r&&MATCH_BUILDINGS[r.type];
   const available=rule?.source?[p.population-p.employed,snapshot.entities.filter(u=>u.side===snapshot.self&&u.kind==="unit").length,...Object.entries(MATCH_UNITS).filter(([,u])=>u.source===rule.source).flatMap(([id,u])=>[p.stock.gold,...[...u.requirements,...(id==="knights"?["horse"]:[])].map(k=>p.stock[k as Resource])])]:null;
   return [e.id,r?.gateOpen,r?.output,r?.workers,r?.waiting,Math.floor((r?.progress??0)),r?.specialStock,p.economy?.worksites.find(w=>w.id===e.id)?.inputBuffer,p.economy?.worksites.find(w=>w.id===e.id)?.pendingOutputs,r?.siegeBuildRemaining?Math.ceil(r.siegeBuildRemaining):0,r?.siegeJobId,r?.miningTargetId,Math.floor(r?.miningProgress??0),r?.crownRemaining,e.health<e.maxHealth?[Math.floor(e.health),p.stock.wood,p.stock.stone,p.stock.gold]:null,available,rule?.storage?[p.stock.wood,p.stock.stone]:null,r?.type==="market"?p.stock:null,p.economy?.worksites.find(w=>w.id===e.id)?.enabled,(rule?.storage||r?.storageParentId)?p.economy?.storages.find(s=>s.id===(r?.storageParentId??e.id)):null,r?.type==="market"?p.economy?.marketOrders:null];
 }),paused,p.economy?.foodDisabled]);
 if(selection.length&&key!==sessionPanelKey&&!contextContent.contains(document.activeElement)){sessionPanelKey=key;updateSelection();}
 else if(selection.length){const meter=contextContent.querySelector<HTMLMeterElement>("meter");if(meter)meter.value=selection.reduce((s,e)=>s+100*e.health/Math.max(1,e.maxHealth),0)/selection.length;if(selection.length===1){const e=selection[0]!;for(const label of contextContent.querySelectorAll<HTMLElement>("[data-session-health]"))label.textContent=Math.round(e.health*100)/100+"/"+Math.round(e.maxHealth*100)/100+" HP";}}

 if(snapshot.paused&&gameRuntime?.mode==="remote")setStatus("Oczekiwanie na połączenie przeciwnika.");
 if(snapshot.scenario?.id==="battle-ai"){
  const counts=[0,0];for(const e of snapshot.entities)if(e.kind==="unit"&&e.type!=="lord")counts[e.side]=(counts[e.side]??0)+1;
  document.querySelector<HTMLElement>(".map-location b")!.textContent="AI 1: "+counts[0]+"/400 · AI 2: "+counts[1]+"/400 · "+Math.floor(snapshot.elapsed)+" s";
 }
 if((snapshot.phase==="finished"||p.eliminated)&&!sessionFinished){sessionFinished=true;openDialog(snapshot.winner==="draw"?"REMIS":snapshot.scenario&&isObserverScenario(snapshot.scenario.id)?"WYGRYWA AI "+(Number(snapshot.winner)+1):snapshot.winner===snapshot.self?"ZWYCIĘSTWO":"PORAŻKA","KONIEC MECZU",'<div class="dialog-row"><span>Mecz zakończony</span><button data-dialog-action="menu">Wróć do menu</button></div>');}
}
async function sendCommand(command:MatchCommand,repeatBuild=false):Promise<void>{
 if(gameRuntime.closed||paused)return;
 if(sessionState.scenario&&isObserverScenario(sessionState.scenario.id)){setStatus("Tryb obserwatora — rozkazy wydaje AI.");return;}
 if(command.type==="expand-storage"&&(command.x===undefined||command.y===undefined)){
  const parent=replicatedWorld.records.get(command.building);if(parent?.side===sessionState.self&&MATCH_BUILDINGS[parent.type]?.storage)selectBuildItem(parent.type,parent.id);return;
 }
 if(pendingCommands>=64){setStatus("Kolejka rozkazów jest pełna.");return;}
 const placing=command.type==="build"||command.type==="build-line"||command.type==="expand-storage";
 if(placing&&pendingPlacement)return;
 if(placing)pendingPlacement=true;
 const placementTool=selectedBuildItemId;
 pendingCommands++;sessionBusy=true;sessionEpoch++;
 const runtime=gameRuntime;
 const task=commandTail.then(async()=>{
  if(runtime.closed)return;
   try{
    const before=placing||command.type==="recruit"?new Set(sessionState.entities.map(e=>e.id)):null;
    const next=await runtime.command(command);applySessionSnapshot(next);
    if(command.type==="build-line"){
      const built=next.entities.filter(e=>e.side===next.self&&e.type===command.building&&!before!.has(e.id)).length;
      setStatus("Wzniesiono "+built+" pól · "+costText(Object.fromEntries(Object.entries(buildingCost(command.building)??{}).map(([k,n])=>[k,n*built]))));
    }else if(command.type==="build"||command.type==="expand-storage")setStatus(command.type==="expand-storage"?"Dostawiono pełny moduł magazynu.":"Wzniesiono budynek.");
    else if(command.type==="recruit")setStatus("Zrekrutowano: "+next.entities.filter(e=>e.side===next.self&&e.type===command.unit&&!before!.has(e.id)).length);
    else setStatus("Rozkaz przyjęty.");
    if(placing&&!repeatBuild&&mode==="build"&&selectedBuildItemId===placementTool)setMode("select");
    // Keep touch acknowledgement, but never draw an order target ring.
    if(lastTouchInput&&inputSettings.vibration&&["attack","garrison","moat","move","attack-move","patrol"].includes(command.type))navigator.vibrate?.(12);
   }
  catch(error){setStatus(error instanceof Error?error.message:"Błąd rozkazu.");}
  // The shared command queue waits for the authoritative acknowledgement.
 }).finally(()=>{if(placing)pendingPlacement=false;pendingCommands--;sessionBusy=pendingCommands>0;});
 commandTail=task;await task;
}
function installHudIcons(){
 hydrateIcons();
 for(const button of document.querySelectorAll<HTMLButtonElement>("[data-category]"))button.querySelector("span")?.replaceChildren(createActionIcon("cmd:"+button.dataset.category!));
 for(const [id,key] of Object.entries({"undo-button":"ui:undo","demolish-button":"ui:demolish","rank-button":"ui:ranking","diplomacy-button":"ui:diplomacy","options-button":"ui:settings","book-button":"ui:report","pause-button":"pause"}))document.querySelector("#"+id+" span")?.replaceChildren(createActionIcon(key));
 for(const [id,key] of Object.entries({build:"cmd:castle",selected:"ui:select",manage:"ui:report",map:"ui:map"}))document.querySelector('#mobile-dock [data-mobile-panel="'+id+'"] span')?.replaceChildren(createActionIcon(key));
 for(const el of document.querySelectorAll<HTMLElement>(".resource-symbol")){const id=el.nextElementSibling?.querySelector("b")?.id.replace("-value","");if(id){el.replaceChildren(createActionIcon("res:"+id));const parent=el.parentElement!;parent.tabIndex=0;parent.setAttribute("role","button");parent.addEventListener("click",renderReports);parent.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();renderReports();}});}}
}
function initializeSession():void{
 installHudIcons();
 chatButton.hidden=!gameRuntime.chat;
 gameRuntime.chat?.subscribe(message=>{
  chatMessages.push(message);
  if(chatMessages.length>60)chatMessages.shift();
  if(dialogContent.querySelector("#match-chat-log")&&!dialogOverlay.hidden)updateChatLog();
  else chatButton.classList.add("active");
 });

 document.querySelector<HTMLElement>(".map-location b")!.textContent=(SCENARIO_CATALOG.find(s=>s.id===scenario.id)?.name??scenario.id)+(gameRuntime.mode==="remote"?" · Sieć":sessionState.players.length===1?" · Rozbudowa":" · AI");
 const popularity=document.querySelector<HTMLElement>("#popularity-value"),scribe=document.querySelector<HTMLElement>("#scribe-popularity");if(popularity)popularity.textContent="—";if(scribe)scribe.textContent="—";
 for(const id of gameRuntime.mode==="remote"?["pause-button","speed-down","speed-up"]:[]){const b=document.querySelector<HTMLButtonElement>("#"+id);if(b)b.disabled=true;}
 applySessionSnapshot(sessionState);centerCamera();renderBuildCategory();
 setStatus(scenario.id==="battle-ai"?"OBSERWATOR · 400 vs 400 · obie armie sterowane przez AI.":isObserverScenario(scenario.id)?"OBSERWATOR · rozkazy wydaje AI.":gameRuntime.mode==="remote"?"MULTIPLAYER · rozkazy wykonuje wspólny silnik na serwerze.":sessionState.players.length===1?"Swobodna rozbudowa · wspólny silnik lokalny.":"SINGLEPLAYER · wspólny silnik lokalny, przeciwnik AI.");
 if(gameRuntime.subscribe){gameRuntime.subscribe(snapshot=>applySessionSnapshot(snapshot),message=>setStatus(message));return;}
 window.setInterval(async()=>{
  if(gameRuntime.closed||sessionPolling||sessionBusy||sessionFinished)return;
  sessionPolling=true;const epoch=sessionEpoch;
  try{const state=await gameRuntime.fetch();if(epoch===sessionEpoch&&!sessionBusy)applySessionSnapshot(state);}
  catch{setStatus(gameRuntime.mode==="remote"?"Połączenie z serwerem przerwane — ponawianie.":"Nie można zaktualizować lokalnej sesji.");}
  finally{sessionPolling=false;}
 },gameRuntime.mode==="local"?100:300);
}

initializeSession();
