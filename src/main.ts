import {takeNetworkRuntime} from "./multiplayer/shared-runtime";
import {ReplicatedWorld} from "./multiplayer/replicated-world";
import {supportedBuild,networkBuildingId,renderNetworkInspector} from "./multiplayer/network-inspector";
import {MATCH_BUILDINGS,MATCH_UNITS,foodTotal,type MatchSnapshot,type MatchCommand,type Resource} from "./multiplayer/rules";
import { TOWN_BUILD_COSTS, WATCHTOWER_COST, calculateRepairCost } from "./engine/town-rules";
import { PRODUCTION_VARIANTS } from "./engine/economy-rules";
import { wholeStock, wholeNumber, signedWhole, healthPercent, wholeProgress, displaySaveDate } from "./ui/numbers";
import { Application, Container, Graphics } from "pixi.js";
import { activeMap, mapSaveKey } from "./maps/active-map";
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
import { advanceBotLord, createBotLordState, type BotLordAction, type BotLordState } from "./engine/bot-lord";
import {
  advanceBotLordEconomy, createBotLordEconomyState, restoreBotLordEconomyState, spendBotResources, refundBotResources,
  BOT_WATCHTOWER_COST, type BotLordBuildAction, type BotLordEconomyState
} from "./engine/bot-economy";
import {
  advanceFireSystem, canCatchFire, createFireSystemState, fireCells, igniteFire, restoreFireSystem, serializeFireSystem,
  type FireCellSave, type FireSystemState
} from "./engine/fire-system";
import { advanceProjectile, projectileDuration, projectilePointAt } from "./engine/projectiles";
import { createEffulgenceRenderGraph } from "./engine/render-graph";
import { expandLegacyUnitRecords } from "./engine/unit-save-migration";
import { SelectionOverlay } from "./ui/selection-overlay";
import { pickVisibleUnit, selectionFootprint, unitsInsideScreenRect, unitScreenCenter } from "./engine/selection";
import { MinimapRenderer } from "./ui/minimap";
import { advanceUnitRoute, planMovementRoute, installRoute, formationDestinations, enqueueMovementOrder, clearMovementOrder, tickMovementOrder, repairInvalidPosition, MovementCrowd } from "./engine/movement";
import { CombatSpatialIndex, canFight, isHostile, isRangedUnit, canStrike, automaticTargetValid, approachRoute, distance } from "./engine/unit-ai";
import {
  createWatchtower, createSpecialBuilding, createTownBuilding, createStorageBuilding, createProductionBuilding, createCombatUnit, createCombatUnits, createFortification, completeMoatPlan, createWorld, drawFootprintOutline, addBuildingFootprintOutline, addRestoredBuildingFootprintOutline, WORLD_SIZE,
  type GameEntity, type TownBuildingType, type LogisticsBuildingType
} from "./engine/world";
import {
  addStorageBuilding,
  addWorksite,
  advanceProduction,
  pickupProductionInput,
  completeProductionInputDelivery,
  advanceSimulation,
  assignAvailableWorkers,
  calculateFearFactor,
  CAMPFIRE,
  campfireIdlePosition,
  setWorksiteEnabled,
  depositStoredResource,
  spendStoredResource,
  storeResource,
  syncResourceCounters,
  totalResource,
  BLESSING_DURATION_SECONDS,
  VILLAGER_MOVE_SPEED,
  getFearDamageMultiplier,
  getFearWorkMultiplier,
  getPopularityModifiers,
  removeWorksite,
  setGameSpeed,
  setHovelCapacity,
  syncPopulationCounters,
  updateBlessedShare,
  createSimulation,
  recruitFromCampfire,
  TAX_RULES
} from "./engine/simulation";
import { BUILD_CATEGORIES, findBuildCategory, findBuildItem } from "./ui/catalog";
import { specialBuildingType, specialSpec, horseStockAfter, canGarrisonClass, withinRadius, type SpecialBuildingType } from "./engine/special-buildings";
import {
  canHireMercenary, canRecruitUnit, RECRUITMENT_RECIPES, resolveLordOutcome, unitCombatState,
  canWorkMoat, canShootWhileMoving, unitAttackInterval, armorDamageMultiplier,
  type GameOutcome, type MercenaryUnitClass, type RecruitableUnitClass
} from "./engine/warfare";
import {
  canPlaceFortification, FORTIFICATION_COSTS, removeFortificationFromTile, setFortificationGate,
  type FortificationKind
} from "./engine/fortifications";
import {
  DEFAULT_STORAGE_CAPACITY, PRODUCTION_RECIPES, RESOURCE_DEFINITIONS, STAGE4_BUILD_COSTS,
  STORAGE_MODULE_CAPACITY, STORAGE_MODULE_COST, canStoreResource, expandStorage,
  normalizeLogistics, removeStorage, storageFreeSlots, storageUsedSlots, tradeAtMarket,
  MARKET_TARGET_MAX, normalizeMarketThresholds, runMarketOrders,
  type MarketThresholds, type ProductionType, type ResourceId, type StorageType
} from "./engine/logistics";
import {
  findGridPath,
  GRID_PIVOT,
  ISO_PROJECTION,
  isBuildableAtWorld,
  isDiggableTerrain,
  viewportToWorld,
  viewportToWorldOnTerrain,
  worldPositionForCell,
  tileAt,
  worldToCell,
  worldToViewport
} from "./engine/grid";
import {
  buildingAllowedTerrainForId,
  buildingFootprintForId,
  rebuildBuildingFootprints,
  releaseBuildingFootprint,
  resolveFootprintPlacement,
  reserveBuildingFootprint,
  type FootprintPlacement
} from "./engine/placement";

const networkRuntime=takeNetworkRuntime();
let networkState=networkRuntime?.initial;
await Promise.all([initRustEngine(),activeMap.id===1?initializeMapOne():Promise.resolve()]);

type ToolMode = "select" | "attack-move" | "build" | "demolish";
const RATION_OPTIONS: [number, string][] = [
  [0, "Brak racji · −8"], [0.5, "Połowa · −4"], [1, "Normalne · 0"],
  [1.5, "Dodatkowe · +4"], [2, "Podwójne · +8"]
];
const MIN_CAMERA_ZOOM = 0.15;
const MAX_CAMERA_ZOOM = 2.0;
type CameraState = { x: number; y: number; zoom: number; rotation: number; center?:{x:number;y:number} };
type SavedEntity = Omit<GameEntity, "group">;
type PlacedStructureCost = {
  wood: number;
  stone: number;
  gold: number;
  housing?: number;
  worksiteId?: string;
  fearObjectId?: string;
  storageId?: string;
  storageModuleId?: string;
  storageModuleSlots?: number;
};

interface GameSave {
  version: 4;
  mapId: 0 | 1;
  savedAt: string;
  simulation: ReturnType<typeof createSimulation>;
  entities: SavedEntity[];
  fires?: FireCellSave[];
  marketThresholds?: MarketThresholds;
  botBaseInitialized?: boolean;
  botEconomy?: BotLordEconomyState;
  selectedIds: string[];
  controlGroups: [number, string[]][];
  placedStructures: [string, PlacedStructureCost][];
  undoStack: string[];
  towerCounter: number;
  townBuildingCounter: number;
  stage4BuildingCounter: number;
  recruitedUnitCounter?: number;
  fortificationCounter?: number;
  gameOutcome?: GameOutcome;
  camera: CameraState;
  cameraBookmarks: [number, CameraState][];
  lastCameraBeforeJump: CameraState | null;
  flattenLatched: boolean;
  hudVisible: boolean;
}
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
const demolishButton = document.querySelector<HTMLButtonElement>("#demolish-button")!;

if (!viewport || !statusMessage || !zoomLabel || !modeLabel || !mapHint ||
    !selectedCountLabel || !contextContent || !contextTitle || !contextSubtitle || !selectionRect ||
    !hud || !hudReveal || !mobileDock || !mobileSheetTitle || !mobileSheetClose || !mobilePanToggle ||
    !minimap || !minimapGrid || !minimapActors || !minimapCamera || !gestureMenu ||
    !dialogOverlay || !dialogTitle || !dialogKicker || !dialogContent || !demolishButton) {
  throw new Error("DOMINIUM game interface is incomplete.");
}

if (window.matchMedia("(max-width: 760px)").matches) {
  mapHint.textContent = "DOTKNIJ: WYBIERZ / ROZKAZ · PRZESUŃ: ZAZNACZ · PRZESUŃ: RUCH MAPY";
}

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
canvas.style.position = "absolute";
canvas.style.inset = "0";
canvas.style.width = "100%";
canvas.style.height = "100%";
canvas.style.zIndex = "0";
viewport.prepend(canvas);

const worldRoot = new Container();
worldRoot.sortableChildren = true;
app.stage.addChild(worldRoot);
const world = createWorld(worldRoot,{empty:!!networkRuntime});
const replicatedWorld=networkRuntime?new ReplicatedWorld(world):undefined;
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
const MAP_PIVOT = GRID_PIVOT;
/** Apply projection only to the visual scene; simulation coordinates stay untouched. */
function applyIsometricCameraTransform(): void {
  if(flatProjection){worldRoot.rotation=0;worldRoot.skew.set(0,0);worldRoot.scale.set(zoom);return;}
  worldRoot.rotation = ISO_PROJECTION.rotation;
  worldRoot.skew.set(ISO_PROJECTION.skew, ISO_PROJECTION.skew);
  worldRoot.scale.set(zoom * ISO_PROJECTION.baseScale);
}
let mode: ToolMode = "select";
let paused = false;
let gameOutcome: GameOutcome = "playing";
let recruitedUnitCounter = 0;
let fortificationCounter = 0;
interface CombatProjectile {
  targetId: string;
  incendiary?: boolean;
  start: { x: number; y: number };
  elapsed: number;
  duration: number;
  damage: number;
  glyph: GlyphDisplay;
}
const combatProjectiles: CombatProjectile[] = [];
const simulation = createSimulation();
let botLordState: BotLordState = createBotLordState(simulation.elapsedSeconds);
let botEconomy: BotLordEconomyState = createBotLordEconomyState(simulation.elapsedSeconds);
let fireSystem: FireSystemState = createFireSystemState();
const fireVisuals = new Map<string, GlyphDisplay>();
let botRaidCounter = 0;
let gold = simulation.gold;
let food = simulation.food;
let wood = simulation.wood;
let stone = simulation.stone;
let towerCounter = 0;
let pointerSession: PointerSession | null = null;
let lastClick: { id: string; at: number } | null = null;
const selectedIds = new Set<string>();
const selectionOverlay = new SelectionOverlay(document.querySelector<HTMLCanvasElement>("#selection-overlay")!);
const controlGroups = new Map<number, string[]>();
const keysDown = new Set<string>();
let activeCategoryId = "castle";
let buildPage = 0;
let inspectedBuildingId = "";
let inspectedBuildingSection = "";
let inspectedMarketResource: ResourceId = "wood";
let inspectedRecruit = "";
let selectedBuildItemId: string | null = null;
let hudVisible = true;
let mobilePanMode = false;
let flattenLatched = false;
let temporaryFlatten = false;
let edgePointer: { x: number; y: number } | null = null;
let minimapPointerId: number | null = null;
let lastSelectedGroupKey: { number: number; at: number } | null = null;
let lastCameraBeforeJump: CameraState | null = null;
const cameraBookmarks = new Map<number, CameraState>();
let marketThresholds: MarketThresholds = {};
let nextMarketTrade = 5;
const placedStructures = new Map<string, PlacedStructureCost>();
const undoStack: string[] = [];
let townBuildingCounter = 0;
let stage4BuildingCounter = 0;
let specialBuildingCounter = 0;
let minimapRefresh = 0;
let moatUiRefresh = 0;
let villagerUiRefreshAccumulator = 0;
const villagerViews = new Map<string, GlyphDisplay>();
let campfireRingGreen: GlyphDisplay;
let campfireRingRed: GlyphDisplay;
let campfireGlyph: GlyphDisplay;
let campfireLabel: GlyphDisplay;
let campfireProgressGlyph: GlyphDisplay;
function createCampfireVisuals(): void {
  campfireRingGreen = addGlyph(world.layers.details, { char: "◌", x: CAMPFIRE.x, y: CAMPFIRE.y, size: 62, color: "#87966b", alpha: 0.9 });
  campfireRingRed = addGlyph(world.layers.details, { char: "◌", x: CAMPFIRE.x, y: CAMPFIRE.y, size: 62, color: "#96372f", alpha: 0 });
  campfireProgressGlyph = addGlyph(world.layers.details, { char: "◔", x: CAMPFIRE.x, y: CAMPFIRE.y, size: 62, color: "#eee4c9", alpha: 0.95 });
  campfireGlyph = addGlyph(world.layers.details, {
    char: "♨", x: CAMPFIRE.x, y: CAMPFIRE.y, size: 35, color: "#d1b16e", alpha: 0.96,
    material: "vfx", height: 0.1, emissive: 1.35, emissiveColor: "#c77943", animated: true,
    entityId: "keep-campfire"
  });
  campfireLabel = addGlyph(world.layers.details, { char: "0/24", x: CAMPFIRE.x, y: CAMPFIRE.y - 44, size: 13, color: "#9aa36d", alpha: 0.9, weight: "bold" });
}
if(!networkRuntime)createCampfireVisuals();
else simulation.villagers=[];
let lastViewportCenter = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };

function setStatus(message: string): void {
  statusMessage.textContent = message;
}

function allSelected(): GameEntity[] {
  return entities.filter((entity) => selectedIds.has(entity.id));
}

function isMoatBridgeSite(col: number, row: number): boolean {
  return entities.some((entity) => entity.fortificationKind === "moat" &&
    entity.gridCol === col && entity.gridRow === row);
}

function isFortificationSiteOccupied(
  kind: FortificationKind,
  tile: { col: number; row: number },
  point: { x: number; y: number }
): boolean {
  return entities.some((entity) => {
    if (!entity.fortificationKind) {
      return entity.kind === "unit" && Math.hypot(entity.x - point.x, entity.y - point.y) < 38;
    }
    if (entity.gridCol !== tile.col || entity.gridRow !== tile.row) return false;
    return !((kind === "bridge" || kind === "drawbridge") && entity.fortificationKind === "moat");
  });
}

function selectedUnits(): GameEntity[] {
  return allSelected().filter((entity) => entity.kind === "unit" && entity.team === "player" && entity.unitClass!=="dogs");
}

function resolveStructureFootprint(itemId: string, point: { x: number; y: number }): FootprintPlacement | null {
  const tile = worldToCell(world.grid, point);
  if (!tile) return null;
  return resolveFootprintPlacement(
    world.grid, tile.col, tile.row, buildingFootprintForId(itemId), buildingAllowedTerrainForId(itemId)
  );
}

function hasUnitInsideFootprint(placement: FootprintPlacement): boolean {
  const occupied = new Set(placement.cells.map((cell) => cell.row * world.grid.columns + cell.col));
  return entities.some((entity) => {
    if (entity.kind !== "unit" || entity.health <= 0) return false;
    const tile = worldToCell(world.grid, entity);
    return !!tile && occupied.has(tile.row * world.grid.columns + tile.col);
  });
}

function registerBuildingFootprint(entity: GameEntity, placement: FootprintPlacement): boolean {
  if (!reserveBuildingFootprint(world.grid, entity, placement)) return false;
  addBuildingFootprintOutline(entity, world.grid, placement);
  return true;
}

function canPlaceBuildPreview(itemId: string, point: { x: number; y: number }): boolean {
  if(networkState){const rule=MATCH_BUILDINGS[networkBuildingId(itemId)],p=networkState.players[networkState.self]!,keep=networkState.entities.find(e=>e.side===networkState!.self&&e.type==="keep"),t=worldToCell(world.grid,point);if(!rule||!supportedBuild(itemId)||!keep||!t||networkState.paused||distance(keep,point)>650||p.stock.wood<rule.wood||p.stock.stone<rule.stone||p.stock.gold<rule.gold)return false;const fp=resolveFootprintPlacement(world.grid,t.col,t.row,rule,buildingAllowedTerrainForId(itemId));return !!fp&&!hasUnitInsideFootprint(fp);}

  if (point.x < 40 || point.y < 40 || point.x > WORLD_SIZE.width - 40 || point.y > WORLD_SIZE.height - 40) return false;
  if (itemId === "crenellations") return !!wallAt(point) && !wallAt(point)!.crenellated && totalResource(simulation,"stone")>=5;
  const special = specialSpec(itemId);
  if(special) return canPlaceSpecial(itemId,point);
  if (FORTIFICATION_BUILDING_IDS.includes(itemId)) {
    const kind = FORTIFICATION_KIND_BY_ITEM[itemId]!;
    const tile = worldToCell(world.grid, point);
    if (!tile || !canPlaceFortification(world.grid, tile.col, tile.row, kind) ||
        (kind === "moat-plan" && !isDiggableTerrain(tile.terrain)) ||
        ((kind === "bridge" || kind === "drawbridge") && !isMoatBridgeSite(tile.col, tile.row)) ||
        isFortificationSiteOccupied(kind, tile, point)) return false;
    const cost = FORTIFICATION_COSTS[kind];
    return totalResource(simulation, "wood") >= cost.wood &&
      totalResource(simulation, "stone") >= cost.stone && simulation.gold >= cost.gold;
  }
  if (STAGE4_BUILDING_IDS.includes(itemId)) {
    const cost = STAGE4_BUILD_COSTS[itemId];
    const placement = stage4PlacementPoint(itemId, point.x, point.y);
    return !!cost && !!placement && totalResource(simulation, "wood") >= cost.wood &&
      totalResource(simulation, "stone") >= cost.stone && simulation.gold >= cost.gold;
  }
  if (!isBuildableAtWorld(world.grid, point)) return false;
  if (itemId === "watchtower") {
    if (simulation.wood < WATCHTOWER_COST.wood || simulation.stone < WATCHTOWER_COST.stone) return false;
    const footprint = resolveStructureFootprint(itemId, point);
    return !!footprint && !hasUnitInsideFootprint(footprint);
  }
  const types: Record<string, TownBuildingType> = {
    hovel: "hovel", chapel: "chapel", church: "church", cathedral: "cathedral", inn: "inn",
    "good-things": "good", "bad-things": "bad", "mercenary-post": "mercenary-camp"
  };
  const type = types[itemId];
  if (!type) return false;
  const cost = TOWN_BUILD_COSTS[type];
  if (simulation.wood < cost.wood || simulation.gold < cost.gold) return false;
  const footprint = resolveStructureFootprint(itemId, point);
  return !!footprint && !hasUnitInsideFootprint(footprint);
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

function buildPreviewFootprint(itemId: string, point: { x: number; y: number }): FootprintPlacement | null {
  if (FORTIFICATION_BUILDING_IDS.includes(itemId) || itemId==="crenellations") return null;
  if (STAGE4_BUILDING_IDS.includes(itemId)) {
    return stage4PlacementPoint(itemId, point.x, point.y)?.footprint ?? null;
  }
  return resolveStructureFootprint(itemId, point);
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
  const worldPoint = screenToWorld(clientX, clientY);
  const tile = worldToCell(world.grid, worldPoint);
  const point = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
  if (!point) {
    buildPreviewLayer.visible = false;
    return;
  }

  const valid = canPlaceBuildPreview(selectedBuildItemId, point);
  const item = findBuildItem(selectedBuildItemId);
  const glyph = item?.glyph ?? "◇";
  const color = valid ? "#9aa36d" : "#96372f";
  const footprint = buildPreviewFootprint(selectedBuildItemId, point);
  const anchor = footprint?.center ?? point;
  syncBuildPreviewFootprint(footprint, color);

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
  mode = next;
  buildPreviewLayer.visible = mode === "build";
  if (mode === "build" && lastBuildPreviewClient) {
    updateBuildPreview(lastBuildPreviewClient.x, lastBuildPreviewClient.y);
  }
  demolishButton.classList.toggle("active", mode === "demolish");
  const labels: Record<ToolMode, string> = {
    select: "ZAZNACZANIE", "attack-move": "ATAK W RUCHU", build: "BUDOWANIE", demolish: "BURZENIE"
  };
  const hints: Record<ToolMode, string> = {
    select: "LPM: WYBÓR / ROZKAZ · SHIFT+LPM: KOLEJNY PUNKT TRASY",
    "attack-move": "LPM WSKAŻ CEL ATAKU W RUCHU · PPM ANULUJE",
    build: "LPM POSTAW WYBRANĄ BUDOWLĘ · PPM ANULUJE",
    demolish: "LPM WYBIERZ WŁASNĄ WIEŻĘ DO BURZENIA · PPM ANULUJE"
  };
  modeLabel.textContent = labels[mode] ?? labels.select;
  mapHint.textContent = hints[mode] ?? hints.select;
  canvas.style.cursor = mode === "select" ? "default" : mode === "attack-move" ? "crosshair" : mode === "build" ? "copy" : "not-allowed";
}

function renderBuildCategory(): void {
  buildingSection.hidden = true;
  contextContent.classList.remove("building-inspector", "orders-inspector");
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
  const focused = document.activeElement;
  const list = document.createElement("div");
  list.className = "build-list";
  list.style.setProperty("--build-columns", String(columns));
  for (const item of items.slice(start, start + pageSize)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "build-item";
    button.classList.toggle("unavailable", !item.implemented || (!!networkRuntime&&!supportedBuild(item.id)));
    if(networkRuntime&&!supportedBuild(item.id))button.disabled=true;
    button.classList.toggle("selected", selectedBuildItemId === item.id);
    button.dataset.buildId = item.id;
    button.setAttribute("aria-pressed", String(selectedBuildItemId === item.id));
    const details = [item.name, item.cost, networkRuntime&&!supportedBuild(item.id)?"Jeszcze niedostępne w multiplayer":!item.implemented&&"Planowane", item.note].filter(Boolean).join(" · ");
    button.title = details;
    button.setAttribute("aria-label", details);
    const glyph = document.createElement("span");
    glyph.className = "build-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = item.glyph;
    const label = document.createElement("b");
    label.textContent = item.name.replace(/ \([^)]*\)$/, "");
    button.append(glyph, label);
    button.addEventListener("click", () => selectBuildItem(item.id));
    list.append(button);
  }
  contextContent.replaceChildren(list);
  if (focused instanceof HTMLButtonElement && focused.dataset.buildId) {
    list.querySelector<HTMLButtonElement>('[data-build-id="' + focused.dataset.buildId + '"]')?.focus({ preventScroll: true });
  }
}

function selectBuildItem(itemId: string): void {
  if(networkRuntime&&!supportedBuild(itemId)){setStatus("Ta mechanika nie jest jeszcze dostępna w meczu sieciowym.");return;}
  const item = findBuildItem(itemId);
  if (!item) return;
  if (item.implemented && paused) {
    setStatus("Gra jest wstrzymana — wznów symulację, aby rozpocząć budowanie.");
    return;
  }
  selectedBuildItemId = itemId;
  renderBuildCategory();
  if (!item.implemented) {
    setMode("select");
    setStatus(item.name + ": " + (item.note ?? "Mechanika nie jest jeszcze dostępna."));
    return;
  }
  setMode("build");
  setStatus([item.name, item.cost, "Wybierz odpowiednie pole na mapie."].filter(Boolean).join(" · "));
}

function setResources(): void {
  gold = simulation.gold; food = simulation.food; wood = simulation.wood; stone = simulation.stone;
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
    popularity.textContent = wholeNumber(simulation.popularity);
    popularity.style.color = simulation.popularity >= 50 ? "#87966b" : "#a63832";
  }
  if (population) population.textContent = simulation.population + "/" + simulation.housing;
  const unemployed = document.querySelector<HTMLElement>("#scribe-unemployed");
  if (unemployed) unemployed.textContent = simulation.unemployed + " PRZY OGNISKU";
  if (face) {
    face.textContent = simulation.popularity >= 65 ? "☺" : simulation.popularity >= 50 ? "◡" : "☹";
    face.style.color = simulation.popularity >= 50 ? "#d1b16e" : "#96372f";
  }
}

function selectionCamera() {
  return { position:{x:worldRoot.position.x,y:worldRoot.position.y}, pivot:MAP_PIVOT, zoom,flat:flatProjection };
}
function renderSelectionOverlay():void {
  selectionOverlay.render(world.grid,selectionCamera(),flattenLatched||temporaryFlatten);
}

function routeVillagerTo(villager: (typeof simulation.villagers)[number], target: { x: number; y: number }): boolean {
  if (!repairInvalidPosition(world.grid, villager)) return false;
  const route = planMovementRoute(world.grid, villager, target);
  if (!route) return false;
  installRoute(villager, route.length ? route : [{x:villager.x,y:villager.y}]);
  return true;
}

function routeVillagerOut(villager: (typeof simulation.villagers)[number]): void {
  const current = worldToCell(world.grid, villager);
  if (!current) return;
  const edgeTiles = world.grid.tiles.filter((tile) =>
    tile.walkable && (tile.row === 0 || tile.row === world.grid.rows - 1 || tile.col === 0 || tile.col === world.grid.columns - 1)
  );
  edgeTiles.sort((left, right) =>
    (Math.abs(left.col - current.col) + Math.abs(left.row - current.row)) -
    (Math.abs(right.col - current.col) + Math.abs(right.row - current.row))
  );
  for (const tile of edgeTiles.slice(0, 12)) {
    const exit = worldPositionForCell(world.grid, tile.col, tile.row);
    if (exit && routeVillagerTo(villager, exit)) return;
  }
}

function advanceVillagerRoute(villager: (typeof simulation.villagers)[number], gameDelta: number): boolean {
  if (!villager.moveTarget) return false;
  const result = advanceUnitRoute(world.grid, villager, VILLAGER_MOVE_SPEED * gameDelta);
  if (result === "blocked") {
    const destination = villager.movementQueue.at(-1) ?? villager.moveTarget;
    if (destination && routeVillagerTo(villager, destination)) return false;
    villager.moveTarget = undefined;
    villager.movementQueue = [];
    return false;
  }
  return !villager.moveTarget && villager.movementQueue.length === 0;
}

function updateVillagerVisuals(realDeltaSeconds: number, forceUiRefresh = realDeltaSeconds === 0): void {
  const safeDelta = Number.isFinite(realDeltaSeconds) ? Math.max(0, realDeltaSeconds) : 0;
  villagerUiRefreshAccumulator += safeDelta;
  const refreshUi = forceUiRefresh || villagerUiRefreshAccumulator >= 0.2;
  if (refreshUi) villagerUiRefreshAccumulator %= 0.2;
  const gameDelta = paused ? 0 : safeDelta * (simulation.speed / 40);
  if (gameDelta > 0) advanceProduction(simulation, gameDelta);
  const activeIds = new Set(simulation.villagers.map((villager) => villager.id));
  for (const [id, glyph] of villagerViews) {
    if (!activeIds.has(id)) { glyph.destroy(); villagerViews.delete(id); }
  }

  const getWorksite = (villager: (typeof simulation.villagers)[number]) =>
    simulation.worksites.find((site) => site.id === (villager.returnWorksiteId ?? villager.worksiteId));
  const getStorage = (storageId: string | undefined) =>
    simulation.logistics.storages.find((storage) => storage.id === storageId);
  const sendWorkerBack = (villager: (typeof simulation.villagers)[number]): void => {
    villager.status = "returning-to-work";
    villager.moveTarget = undefined;
    villager.movementQueue = [];
  };
  const deliverCargo = (villager: (typeof simulation.villagers)[number]): boolean => {
    const storage = getStorage(villager.targetStorageId);
    if (!storage || !villager.cargo?.length) return false;
    const remaining: NonNullable<typeof villager.cargo> = [];
    for (const item of villager.cargo) {
      const stored = storeResource(simulation, storage.id, item.resource, item.amount);
      if (stored + 0.000001 < item.amount) remaining.push({ resource: item.resource, amount: item.amount - stored });
    }
    if (remaining.length) {
      villager.cargo = remaining;
      const alternative = simulation.logistics.storages
        .filter((candidate) => candidate.id !== storage.id && remaining.every((item) => canStoreResource(candidate, item.resource, item.amount)))
        .sort((a, b) => Math.hypot(a.x - villager.x, a.y - villager.y) - Math.hypot(b.x - villager.x, b.y - villager.y))[0];
      if (alternative) {
        villager.targetStorageId = alternative.id;
        villager.status = "hauling-output";
        villager.moveTarget = undefined;
        villager.movementQueue = [];
      } else {
        villager.status = "waiting-at-storage";
      }
      return false;
    }
    villager.cargo = undefined;
    villager.logisticsTask = undefined;
    villager.targetStorageId = undefined;
    sendWorkerBack(villager);
    setResources();
    return true;
  };

  let returnedToCampfire = false;
  for (const villager of simulation.villagers) {
    let glyph = villagerViews.get(villager.id);
    if (!glyph) {
      glyph = addGlyph(world.layers.actors, {
        char: villager.role === "priest" ? "♙" : "♟",
        x: villager.x, y: villager.y, size: 19,
        color: villager.status === "leaving" ? "#96372f" : villager.cargo?.length ? "#d1b16e" : villager.role === "priest" ? "#eee4c9" : "#9aa36d",
        alpha: 0.96, stroke: "#10140f", strokeWidth: 1,
        material: "unit", height: 0.24, entityId: villager.id,
      });
      villagerViews.set(villager.id, glyph);
    }
    glyph.text = villager.role === "priest" ? "♙" : "♟";
    glyph.style.fill = villager.status === "leaving" ? "#96372f" : villager.cargo?.length ? "#d1b16e" : villager.role === "priest" ? "#eee4c9" : "#9aa36d";

    if (villager.status === "walking-to-work" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const target = { x: villager.targetX ?? villager.x, y: villager.targetY ?? villager.y };
      if (!routeVillagerTo(villager, target)) {
        for (const site of simulation.worksites) {
          const workerIndex = site.workerIds.indexOf(villager.id);
          if (workerIndex >= 0) site.workerIds.splice(workerIndex, 1);
        }
        villager.status = "idle";
        villager.worksiteId = undefined;
        villager.targetX = undefined;
        villager.targetY = undefined;
        villager.role = "laborer";
        syncPopulationCounters(simulation);
      }
    }
    if (["fetching-input", "hauling-output", "waiting-for-route"].includes(villager.status) &&
        !villager.moveTarget && villager.movementQueue.length === 0) {
      const returning = villager.status === "waiting-for-route" && !!villager.returnWorksiteId && !villager.targetStorageId;
      const destination = returning ? getWorksite(villager) : getStorage(villager.targetStorageId);
      if (destination) {
        const routed = routeVillagerTo(villager, destination);
        if (routed) villager.status = returning ? "returning-to-work" : villager.logisticsTask === "fetch-input" ? "fetching-input" : "hauling-output";
        else villager.status = "waiting-for-route";
      } else {
        villager.status = "waiting-for-route";
      }
    }
    if (villager.status === "waiting-at-storage") {
      if (villager.logisticsTask === "fetch-input" && !villager.cargo) pickupProductionInput(simulation, villager.id);
      else deliverCargo(villager);
    }
    if (villager.status === "returning-to-work" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const site = getWorksite(villager);
      if (site && !routeVillagerTo(villager, site)) {
        villager.status = "waiting-for-route";
        site.waitingReason = "Pracownik nie ma drożnej trasy powrotnej";
      }
    }
    if (villager.status === "returning-to-campfire" && !villager.moveTarget && villager.movementQueue.length === 0) {
      routeVillagerTo(villager, CAMPFIRE);
    }
    if (villager.status === "leaving" && !villager.moveTarget && villager.movementQueue.length === 0) {
      routeVillagerOut(villager);
    }

    const movingStatuses = ["walking-to-work", "returning-to-campfire", "leaving", "fetching-input", "hauling-output", "returning-to-work"];
    if (gameDelta > 0 && movingStatuses.includes(villager.status)) {
      const arrived = advanceVillagerRoute(villager, gameDelta);
      if (arrived && villager.status === "leaving") villager.departed = true;
      if (arrived && villager.status === "returning-to-campfire") {
        const idlePosition = campfireIdlePosition(simulation.villagers.filter((candidate) => candidate.status === "idle").length);
        villager.x = idlePosition.x;
        villager.y = idlePosition.y;
        villager.status = "idle";
        villager.targetX = undefined;
        villager.targetY = undefined;
        villager.moveTarget = undefined;
        villager.movementQueue = [];
        returnedToCampfire = true;
      }
      if (arrived && villager.status === "walking-to-work") {
        const site = getWorksite(villager);
        if (site) {
          const slot = Math.max(0, site.workerIds.indexOf(villager.id));
          const angle = slot * 2.399963229728653;
          villager.x = site.x + Math.cos(angle) * 22;
          villager.y = site.y + Math.sin(angle) * 18;
        }
        villager.status = "working";
      } else if (arrived && villager.status === "fetching-input") {
        pickupProductionInput(simulation, villager.id);
      } else if (arrived && villager.status === "hauling-output") {
        deliverCargo(villager);
      } else if (arrived && villager.status === "returning-to-work") {
        const site = getWorksite(villager);
        if (villager.logisticsTask === "fetch-input") {
          completeProductionInputDelivery(simulation, villager.id);
        } else {
          villager.logisticsTask = undefined;
          villager.targetStorageId = undefined;
          villager.returnWorksiteId = undefined;
          villager.status = "working";
        }
        if (site) {
          const slot = Math.max(0, site.workerIds.indexOf(villager.id));
          const angle = slot * 2.399963229728653;
          villager.x = site.x + Math.cos(angle) * 22;
          villager.y = site.y + Math.sin(angle) * 18;
        }
      }
    }
    glyph.position.set(villager.x, villager.y);
    const terrainRise = Math.max(0,worldToCell(world.grid,villager)?.elevation??0)*world.grid.heightStep;
    setGlyphTreeTerrainLift(glyph, flattenLatched||temporaryFlatten?0:terrainRise);
  }

  if (returnedToCampfire) assignAvailableWorkers(simulation);

  // Priests roam between residents. Blessings expire, so they revisit the least recently blessed people.
  for (const priest of simulation.villagers.filter((villager) => villager.role === "priest" && villager.status === "working")) {
    if (priest.blessingReadyAt && priest.blessingReadyAt > simulation.elapsedSeconds) continue;
    let target = simulation.villagers.find((villager) => villager.id === priest.blessingTargetId && villager.status !== "leaving" && villager.role !== "priest");
    if (!target || (!priest.moveTarget && priest.movementQueue.length === 0 && Math.hypot(target.x - priest.x, target.y - priest.y) < 70)) {
      target = simulation.villagers
        .filter((villager) => villager.status !== "leaving" && villager.role !== "priest" && villager.id !== priest.id)
        .sort((left, right) => left.blessedUntil - right.blessedUntil || Math.hypot(left.x - priest.x, left.y - priest.y) - Math.hypot(right.x - priest.x, right.y - priest.y))[0];
      priest.blessingTargetId = target?.id;
      priest.moveTarget = undefined;
      priest.movementQueue = [];
    }
    if (!target) continue;
    if (Math.hypot(target.x - priest.x, target.y - priest.y) <= 68) {
      target.blessedUntil = simulation.elapsedSeconds + BLESSING_DURATION_SECONDS;
      priest.blessingTargetId = undefined;
      priest.blessingReadyAt = simulation.elapsedSeconds + 2;
      priest.moveTarget = undefined;
      priest.movementQueue = [];
      continue;
    }
    if (!priest.moveTarget && priest.movementQueue.length === 0) routeVillagerTo(priest, target);
    if (gameDelta > 0) advanceVillagerRoute(priest, gameDelta);
    const view = villagerViews.get(priest.id);
    if (view) view.position.set(priest.x, priest.y);
  }

  if (refreshUi) {
    syncPopulationCounters(simulation);
    syncResourceCounters(simulation);
    simulation.fear = calculateFearFactor(simulation.fearObjects, simulation.population);
    updateBlessedShare(simulation);
    const topPopulation = document.querySelector<HTMLElement>("#population-value");
    if (topPopulation) topPopulation.textContent = simulation.population + "/" + simulation.housing;
    const topPopularity = document.querySelector<HTMLElement>("#popularity-value");
    if (topPopularity) topPopularity.textContent = wholeNumber(simulation.popularity);
    campfireRingGreen.alpha = simulation.popularity >= 50 ? 0.95 : 0.12;
    campfireRingRed.alpha = simulation.popularity < 50 ? 0.95 : 0.12;
    campfireLabel.text = simulation.unemployed + "/24 · " + wholeProgress(simulation.spawnProgress * 100) + "%";
    campfireLabel.style.fill = simulation.unemployed >= 24 ? "#96372f" : "#9aa36d";
    const ring = ["◔", "◑", "◕", "●"];
    campfireProgressGlyph.text = ring[Math.min(3, Math.floor(simulation.spawnProgress * 4))] ?? "◔";
    campfireProgressGlyph.alpha = simulation.popularity >= 50 && simulation.population < simulation.housing && simulation.unemployed < 24 ? 0.95 : 0.18;
    campfireGlyph.alpha = simulation.unemployed >= 24 ? 0.55 : 0.96;
    updateScribe();
  }
}

const variantNamesForMain: Partial<Record<ResourceId, string>> = {
  bow: "Łuk", crossbow: "Kusza", spear: "Włócznia", pike: "Pika", mace: "Buzdygan", sword: "Miecz"
};


function recruitmentSpawnPoint(sourceBuildingId: string): { x: number; y: number } | null {
  const source = entities.find((entity) => entity.id === sourceBuildingId);
  if (!source) return null;
  const origin = worldToCell(world.grid, source);
  if (!origin) return null;
  const candidates: { x: number; y: number; distance: number }[] = [];
  for (let radius = 1; radius <= 5; radius += 1) {
    for (let dr = -radius; dr <= radius; dr += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue;
        const col = origin.col + dc;
        const row = origin.row + dr;
        const tile = world.grid.tiles[row * world.grid.columns + col];
        if (!tile || !tile.walkable || !tile.buildable) continue;
        const point = worldPositionForCell(world.grid, col, row);
        if (!point || !findGridPath(world.grid, source, point)) continue;
        if (entities.some((entity) => Math.hypot(entity.x - point.x, entity.y - point.y) < (entity.kind === "building" ? 62 : 46))) continue;
        candidates.push({ ...point, distance: Math.hypot(point.x - source.x, point.y - source.y) });
      }
    }
    if (candidates.length) break;
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0] ? { x: candidates[0].x, y: candidates[0].y } : null;
}

function recruitmentSource(id:string):"barracks"|"cathedral"|"engineer-guild"|"diggers-guild"|undefined {
  if(id==="barracks"||specialBuildingType(id)==="barracks")return "barracks";
  if(id.startsWith("cathedral-"))return "cathedral";
  const type=specialBuildingType(id);return type==="engineer-guild"||type==="diggers-guild"?type:undefined;
}
function availableStable():GameEntity|undefined {return entities.find(e=>e.team==="player"&&e.health>0&&specialBuildingType(e.id)==="stables"&&(e.specialStock??0)>=1);}
function recruitAtBarracks(unitClass: RecruitableUnitClass, buildingId = "barracks"): void {
  if (paused || gameOutcome !== "playing") {
    setStatus("Rekrutacja jest dostępna wyłącznie podczas aktywnej rozgrywki.");
    return;
  }
  const recipe = RECRUITMENT_RECIPES[unitClass];
  const source = recruitmentSource(buildingId);
  if (!recipe || !source || recipe.source !== source || !entities.some(e=>e.id===buildingId&&e.team==="player"&&e.health>0)) return;
  const stable=unitClass==="knights"?availableStable():undefined;
  if(unitClass==="knights"&&!stable){setStatus("Rycerz wymaga wolnego konia w stajni.");return;}
  const requirements = recipe.requirements;
  const primaryStock = requirements[0] ? totalResource(simulation, requirements[0]) : 1;
  const hasEquipment = requirements.every((resource) => totalResource(simulation, resource) >= 1);
  if (!canRecruitUnit(unitClass, simulation.unemployed, primaryStock, gameOutcome, simulation.gold) ||
      !hasEquipment || !simulation.villagers.some((villager) => villager.status === "idle")) {
    setStatus("Brakuje bezrobotnego chłopa, złota lub wyposażenia w Zbrojowni.");
    renderSelectionPanel();
    return;
  }
  const spawn = recruitmentSpawnPoint(buildingId);
  if (!spawn) {
    setStatus("Brak wolnego, dostępnego pola przy budynku rekrutacji. Oczyść miejsce na wymarsz żołnierza.");
    return;
  }
  const spent: ResourceId[] = [];
  for (const resource of requirements) {
    if (!spendStoredResource(simulation, resource, 1)) {
      for (const recovered of spent) storeResource(simulation, "armory", recovered, 1);
      setStatus("Wyposażenie musi znajdować się fizycznie w Zbrojowni.");
      return;
    }
    spent.push(resource);
  }
  if (!recruitFromCampfire(simulation)) {
    for (const resource of spent) storeResource(simulation, "armory", resource, 1);
    setStatus("Nie znaleziono bezrobotnego mieszkańca przy ognisku.");
    return;
  }
  simulation.gold -= recipe.goldCost;
  if(stable)stable.specialStock!--;
  recruitedUnitCounter += 1;
  const unit = createCombatUnit(
    world.layers.actors,
    "recruit-" + unitClass + "-" + recruitedUnitCounter,
    unitClass,
    spawn.x,
    spawn.y,
    "player"
  );
  entities.push(unit);
  syncPopulationCounters(simulation);
  syncResourceCounters(simulation);
  setResources();
  updateVillagerVisuals(0);
  renderMinimap();
  replaceSelection([unit]);
  const equipment = requirements.map((resource) => RESOURCE_DEFINITIONS[resource].name).join(" + ");
  setStatus("Zwerbowano " + recipe.label + ". Koszt: " + recipe.goldCost + " złota, 1 bezrobotny" + (equipment ? " i " + equipment : "") + ".");
}

function launchBotRaid(raid: BotLordAction): void {
  const playerLord = entities.find((entity) => entity.lordSide === "player" && entity.health > 0);
  const spawn = recruitmentSpawnPoint("enemy-lord");
  if (!playerLord || !spawn) return;
  const unitClass = raid.wave % 3 === 0 ? "slaves" : "raiders";
  if (!spendBotResources(botEconomy, { gold: raid.unitCount * 5, wood: 0, stone: 0 })) {
    setStatus("Wroga fala została opóźniona: skład przeciwnika nie ma złota na rekrutację.");
    return;
  }
  botRaidCounter += 1;
  const units = createCombatUnits(
    world.layers.actors,
    "bot-" + unitClass + "-" + botRaidCounter,
    unitClass,
    raid.unitCount,
    spawn.x,
    spawn.y,
    "enemy"
  );
  const spawnReserved = new Set(entities.filter(e=>e.kind==="unit"&&e.health>0).map(e=>Math.floor(e.x/world.grid.tileWidth)+":"+Math.floor(e.y/world.grid.tileHeight)));
  for (const unit of units) {
    repairInvalidPosition(world.grid, unit, spawnReserved);
    world.updateEntityVisualElevation(unit);
    unit.stance = "aggressive";
    unit.attackMoveTarget = { x: playerLord.x, y: playerLord.y };
  }
  entities.push(...units);
  renderMinimap();
  setStatus("Zwiadowca donosi: wroga fala " + raid.wave + " rusza na Siedzibę.");
}

function buildBotWatchtower(action: BotLordBuildAction): boolean {
  const sites = activeMap.id===1? [[-90,-120],[80,-140],[-200,100],[20,170],[150,-100],[-230,-20]].map(([x,y])=>({x:activeMap.start.enemyKeep.x+x!,y:activeMap.start.enemyKeep.y+y!})): [
    { x: 2160, y: 400 }, { x: 2330, y: 380 },
    { x: 2050, y: 620 }, { x: 2270, y: 690 },
    { x: 2400, y: 420 }, { x: 2020, y: 500 }
  ];
  for (const site of sites) {
    const tile = worldToCell(world.grid, site);
    const point = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
    if (!tile?.walkable || !tile.buildable || !point) continue;
    const footprint = resolveStructureFootprint("bot-watchtower", point);
    if (!footprint || hasUnitInsideFootprint(footprint)) continue;
    const tower = createWatchtower(world.layers.structures, footprint.center.x, footprint.center.y, action.index, "enemy");
    if (!registerBuildingFootprint(tower, footprint)) { tower.group.destroy({ children: true }); continue; }
    entities.push(tower);
    renderMinimap();
    setStatus("BotLord umacnia zamek. Wzniesiono wieżę obronną przeciwnika.");
    return true;
  }
  return false;
}

function recruitAtMercenaryCamp(unitClass: MercenaryUnitClass, campId: string): void {
  if (paused || gameOutcome !== "playing") {
    setStatus("Najemników można wynajmować tylko podczas aktywnej rozgrywki.");
    return;
  }
  const recipe = RECRUITMENT_RECIPES[unitClass];
  const camp = entities.find((entity) => entity.id === campId && entity.id.startsWith("mercenary-camp-"));
  if (!recipe || recipe.source !== "mercenary" || !camp) return;
  if (!canHireMercenary(unitClass, simulation.gold, gameOutcome, simulation.unemployed) ||
      !simulation.villagers.some(v=>v.status==="idle")) {
    setStatus("Brakuje złota lub bezrobotnego chłopa na wynajęcie: " + recipe.label + ".");
    renderSelectionPanel();
    return;
  }
  const spawn = recruitmentSpawnPoint(campId);
  if (!spawn) {
    setStatus("Brak wolnego pola przy obozie najemników.");
    return;
  }
  if (!recruitFromCampfire(simulation)) { setStatus("Brak bezrobotnego chłopa."); return; }
  simulation.gold -= recipe.goldCost;
  recruitedUnitCounter += 1;
  const unit = createCombatUnit(
    world.layers.actors,
    "mercenary-" + unitClass + "-" + recruitedUnitCounter,
    unitClass,
    spawn.x,
    spawn.y,
    "player"
  );
  entities.push(unit);
  syncPopulationCounters(simulation);
  updateVillagerVisuals(0);
  setResources();
  renderMinimap();
  replaceSelection([unit]);
  setStatus("Wynajęto " + recipe.label + " za " + recipe.goldCost + " złota. Najemnik zużywa jednego bezrobotnego, ale nie wyposażenie.");
}

function buildingRepairCost(entity: GameEntity): Pick<PlacedStructureCost, "wood" | "stone" | "gold"> | undefined {
  if (entity.kind !== "building" || entity.team !== "player" || entity.health <= 0 ||
      entity.health >= entity.maxHealth || entity.fortificationKind === "moat-plan" ||
      entity.fortificationKind === "moat") return;
  const construction = placedStructures.get(entity.id) ?? { wood: 0, stone: 30, gold: 0 };
  return calculateRepairCost(construction,entity.health,entity.maxHealth);
}

function repairBuilding(entity: GameEntity): void {
  const cost = buildingRepairCost(entity);
  if (!cost || paused || gameOutcome !== "playing") return;
  if (entities.some((other) => other.team === "enemy" && other.kind === "unit" && other.health > 0 &&
      Math.hypot(other.x - entity.x, other.y - entity.y) < 150)) {
    setStatus("Odpędź wrogie jednostki, aby naprawić budowlę.");
    return;
  }
  if (totalResource(simulation, "wood") < cost.wood || totalResource(simulation, "stone") < cost.stone ||
      simulation.gold < cost.gold) {
    setStatus("Brakuje surowców do naprawy.");
    renderSelectionPanel();
    return;
  }
  if (cost.wood) spendStoredResource(simulation, "wood", cost.wood);
  if (cost.stone) spendStoredResource(simulation, "stone", cost.stone);
  simulation.gold -= cost.gold;
  entity.health = entity.maxHealth;
  setResources();
  renderSelectionPanel();
  setStatus("Naprawiono: " + entity.name + ".");
}

function renderSelectionPanel(): void {
  contextContent.classList.remove("build-catalog");
  buildPager.hidden = true;
  buildingSection.hidden = true;
  contextContent.classList.remove("building-inspector", "orders-inspector");
  const selection = allSelected();
  const units = selection.filter((entity) => entity.kind === "unit");
  const buildings = selection.filter((entity) => entity.kind === "building");
  selectedCountLabel.textContent = String(selection.length);

  if (selection.length === 0) {
    if (hud.dataset.mobilePanel === "selected") {
      contextTitle.textContent = "BRAK ZAZNACZENIA";
      contextSubtitle.textContent = "DOTKNIJ OBIEKT NA MAPIE, ABY ZOBACZYĆ JEGO SZCZEGÓŁY";
      contextContent.innerHTML = '<div class="empty-context"><span>⚑</span><b>Nic nie zaznaczono</b><p>Dotknij budynku lub żołnierza na mapie. Tutaj pojawią się jego informacje i dostępne rozkazy.</p></div>';
    } else {
      renderBuildCategory();
    }
    return;
  }

  selectedBuildItemId = null;
  contextTitle.textContent = selection.length === 1 ? "PANEL OBIEKTU" : "PANEL WIELU OBIEKTÓW";
  contextSubtitle.textContent = selection.length + " ZAZNACZONYCH · DANE I DOSTĘPNE ROZKAZY";
  if(networkState){contextTitle.textContent=selection.length===1?selection[0]!.name:"Zaznaczenie · "+selection.length;contextContent.classList.add("orders-inspector");renderNetworkInspector(contextContent,selection,networkState,c=>void sendNetwork(c),()=>{setMode("select");setStatus("Wskaż cel marszu. Atak w ruchu nie jest jeszcze dostępny.");});return;}
  if (selection.length > 1 || selection[0]!.kind === "unit") {
    const single = selection.length === 1 ? selection[0] : undefined;
    const ownUnits = units.filter((unit) => unit.team === "player" && unit.unitClass!=="dogs");
    const health = selection.reduce((sum, entity) => sum +
      Math.min(100, Math.max(0, entity.health/Math.max(1,entity.maxHealth)*100)), 0) / selection.length;
    contextTitle.textContent = single?.name ?? "Zaznaczenie · " + selection.length;
    contextSubtitle.textContent = single?.description ?? "";
    contextContent.classList.add("orders-inspector");
    const actions = [
      ["stance", "stand-ground", "⚑", "Utrzymaj", "Utrzymaj pozycję"],
      ["stance", "defensive", "🛡", "Broń", "Postawa obronna"],
      ["stance", "aggressive", "⚔", "Nacieraj", "Postawa agresywna"],
      ["command", "stop", "✋", "Stop", "Zatrzymaj ruch"],
      ["command", "attack-move", "➶", "Marsz", "Atak w ruchu"]
    ] as const;
    const buttons = ownUnits.length ? actions.map(([kind, value, icon, label, title]) => {
      const pressed = kind === "stance" ? ' aria-pressed="' + ownUnits.every((unit) => (unit.stance ?? "defensive") === value) + '"' : "";
      return '<button type="button" data-' + kind + '="' + value + '" title="' + title + '" aria-label="' + title + '"' + pressed +
        '><span aria-hidden="true">' + icon + '</span><small>' + label + '</small></button>';
    }).join("") : "";
    const info = single ? (single.team === "enemy" ? "Przeciwnik" : "Twoja jednostka") :
      units.length + " jedn. · " + buildings.length + " bud.";
    contextContent.innerHTML = '<div class="order-summary"><span>' + info + '</span>' +
      '<meter min="0" max="100" value="' + health + '" aria-label="Wytrzymałość"></meter><b>♥ ' +
      healthPercent(health) + '%</b></div>' + (buttons ? '<div class="order-grid">' + buttons + '</div>' : '');
    if (!single && units.length) {
      const filter = document.createElement("select");
      filter.setAttribute("aria-label", "Filtruj grupę według typu");
      filter.add(new Option("Filtruj grupę…", ""));
      const types = [...new Set(units.map((unit) => unit.unitClass ?? unit.role))];
      for (const [index, type] of types.entries()) {
        const name = RECRUITMENT_RECIPES[type as RecruitableUnitClass]?.label ?? type;
        const count = units.filter((unit) => (unit.unitClass ?? unit.role) === type).length;
        filter.add(new Option("Tylko " + name + " ×" + count, String(index + 1)));
        filter.add(new Option("Usuń " + name + " ×" + count, String(-index - 1)));
      }
      filter.addEventListener("change", () => {
        const choice = Number(filter.value);
        if (!choice) return;
        const type = types[Math.abs(choice) - 1];
        replaceSelection(selection.filter((item) => (item.kind === "unit" && (item.unitClass ?? item.role) === type) === (choice > 0)));
      });
      contextContent.querySelector(".order-summary")!.prepend(filter);
    }
  } else {
    const entity = selection[0]!;
    if (entity.kind === "building" && inspectedBuildingId !== entity.id) {
      inspectedBuildingId = entity.id;
      inspectedBuildingSection = "";
      inspectedMarketResource = "wood";
      inspectedRecruit = "";
    }
    const health = Math.max(0, Math.min(100, (entity.health / Math.max(1, entity.maxHealth)) * 100));
    const worksite = entity.kind === "building"
      ? simulation.worksites.find((site) => site.id === entity.id)
      : undefined;
    const storage = entity.kind === "building"
      ? simulation.logistics.storages.find((candidate) => candidate.id === entity.id)
      : undefined;
    const storageRows = storage
      ? (Object.entries(storage.inventory) as [ResourceId, number][]).filter(([, amount]) => amount > 0)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([resource, amount]) => '<option>' + RESOURCE_DEFINITIONS[resource].name + ' · ' + wholeStock(amount) + '</option>').join("")
      : '';
    const storageMarkup = storage
      ? '<div class="storage-panel"><div class="selection-meta">MAGAZYN · WYKORZYSTANIE POL <b>' + storageUsedSlots(storage) + '/' + storage.capacitySlots +
        ' · WOLNE ' + storageFreeSlots(storage) + '</b></div>' + (storageRows ? '<select aria-label="Zapasy magazynu">' + storageRows + '</select>' : '<span>Magazyn jest pusty</span>') +
        '<button type="button" data-storage-expand="' + storage.id + '"' + (paused ? ' disabled' : '') + ' title="Koszt: ' + STORAGE_MODULE_COST.wood + ' drewna / ' + STORAGE_MODULE_COST.stone + ' kamienia">＋ ' + STORAGE_MODULE_CAPACITY + ' pól</button></div>'
      : '';
    const worksiteStatus = worksite?.waitingReason ? ' · ' + worksite.waitingReason : worksite?.productionType ? ' · POSTĘP ' + wholeProgress(((worksite.productionProgress ?? 0) / PRODUCTION_RECIPES[worksite.productionType].cycleSeconds) * 100) + '%' : '';
    const variants = PRODUCTION_VARIANTS;
    const availableVariants = worksite?.productionType ? variants[worksite.productionType] : undefined;
    const variantNames: Partial<Record<ResourceId, string>> = { bow: "Łuk", crossbow: "Kusza", spear: "Włócznia", pike: "Pika", mace: "Buzdygan", sword: "Miecz" };
    const variantMarkup = availableVariants
      ? '<div class="selection-meta">PRODUKOWANE UZBROJENIE</div><div class="variant-controls">' + availableVariants.map((variant) =>
        '<button type="button" data-production-variant="' + variant + '" data-worksite-id="' + worksite!.id + '" class="' + ((worksite!.outputVariant ?? PRODUCTION_RECIPES[worksite!.productionType!].output.resource) === variant ? 'active' : '') + '"' + (paused ? ' disabled' : '') + '>' + variantNames[variant] + '</button>'
      ).join("") + '</div>'
      : '';
    const worksiteMarkup = worksite
      ? '<div class="worksite-controls"><div class="selection-meta">PRACOWNICY <b>' + worksite.workerIds.length + '/' + worksite.requiredWorkers +
        ' · ' + (worksite.enabled === false ? 'WSTRZYMANO' : 'AKTYWNY') + worksiteStatus + '</b></div>' + variantMarkup + '<button type="button" data-worksite-toggle="' + worksite.id + '"' +
        (paused ? ' disabled' : '') + '>' + (worksite.enabled === false ? '▶ WZNÓW PRACĘ' : 'Ⅱ WSTRZYMAJ PRACĘ') + '</button></div>'
      : '';
    const marketResources: ResourceId[] = ["wood", "stone", "iron", "pitch", "wheat", "flour", "hops", "beer", "apples", "cheese", "meat", "bread", "bow", "crossbow", "spear", "pike", "mace", "sword", "leatherArmor", "plateArmor"];
    const repairCost = buildingRepairCost(entity);
    const repairMarkup = repairCost
      ? '<div class="worksite-controls"><button type="button" data-building-repair' + (paused ? ' disabled' : '') +
        '>NAPRAW · ' + [
          repairCost.wood ? repairCost.wood + ' drewna' : '',
          repairCost.stone ? repairCost.stone + ' kamienia' : '',
          repairCost.gold ? repairCost.gold + ' zł' : ''
        ].filter(Boolean).join(' / ') + '</button></div>'
      : '';
    const rationMarkup = storage?.type === "granary" && entity.team === "player"
      ? '<div class="worksite-controls"><label>Racje żywnościowe <select data-granary-ration' +
        (paused ? ' disabled' : '') + '>' + RATION_OPTIONS.map(([value, label]) =>
          '<option value="' + value + '"' + (simulation.ration === value ? ' selected' : '') + '>' + label + '</option>'
        ).join('') + '</select></label></div>'
      : '';
    const marketPicker = '<select data-market-picker aria-label="Towar">' + marketResources.map((resource) =>
      '<option value="' + resource + '"' + (resource === inspectedMarketResource ? ' selected' : '') + '>' +
      RESOURCE_DEFINITIONS[resource].name + '</option>').join("") + '</select>';
    const marketMarkup = (automatic: boolean) => entity.team === "player" && entity.id.startsWith("market-")
      ? '<div class="market-panel">' +
        [inspectedMarketResource].map((resource) => {
          const info = RESOURCE_DEFINITIONS[resource];
          const owned = totalResource(simulation, resource);
          const thresholds = marketThresholds[resource];
          const thresholdInput = (direction: "buy" | "sell", label: string) =>
            '<label>' + label + ' <input type="number" step="1" min="' + (direction === 'buy' ? 1 : 0) +
            '" max="' + MARKET_TARGET_MAX + '" data-market-threshold="' + direction + '" data-market-resource="' + resource +
            '" aria-label="' + info.name + ' · ' + label + '" value="' + (thresholds?.[direction] ?? '') +
            '"' + (paused ? ' disabled' : '') + '></label>';
          return '<div class="market-row"><span>' + marketPicker + '<small>Masz: <b data-market-stock="' + resource + '">' +
            wholeStock(owned) + '</b> · ' + info.buyPrice + '/' + info.sellPrice + ' zł</small></span>' +
            (automatic ? '</div><div class="market-thresholds">' +
              thresholdInput("buy", "Kupuj do") + thresholdInput("sell", "Sprzedawaj powyżej") +
              '</div>' : '<div>' +
            '<button type="button" data-market-direction="buy" data-market-resource="' + resource + '" data-market-quantity="1"' + (paused ? ' disabled' : '') + '>+1</button>' +
            '<button type="button" data-market-direction="buy" data-market-resource="' + resource + '" data-market-quantity="5"' + (paused ? ' disabled' : '') + '>+5</button>' +
            '<button type="button" data-market-direction="sell" data-market-resource="' + resource + '" data-market-quantity="1"' + (paused ? ' disabled' : '') + '>−1</button>' +
            '<button type="button" data-market-direction="sell" data-market-resource="' + resource + '" data-market-quantity="5"' + (paused ? ' disabled' : '') + '>−5</button></div></div>');
        }).join("") + '</div>'
      : '';
    const recruitSource = recruitmentSource(entity.id) ?? "mercenary";
    const recruitTypes = (Object.keys(RECRUITMENT_RECIPES) as RecruitableUnitClass[])
      .filter((unitClass) => RECRUITMENT_RECIPES[unitClass].source === recruitSource);
    const recruitType = recruitTypes.find((unitClass) => unitClass === inspectedRecruit) ?? recruitTypes[0]!;
    const recruitPicker = '<select data-recruit-picker aria-label="Typ jednostki">' + recruitTypes.map((unitClass) =>
      '<option value="' + unitClass + '"' + (unitClass === recruitType ? ' selected' : '') + '>' +
      RECRUITMENT_RECIPES[unitClass].label + '</option>').join("") + '</select>';
    const barracksMarkup = entity.team === "player" && recruitSource !== "mercenary"
      ? '<div class="worksite-controls"><div class="selection-meta">' + (recruitSource === "cathedral" ? "KATEDRA · CZARNI MNISI" : entity.name.toUpperCase()+" · WERBUNEK") + '</div>' +
        [recruitType].map((unitClass) => {
          const recipe = RECRUITMENT_RECIPES[unitClass];
          if (recipe.source !== recruitSource) return "";
          const stocks = recipe.requirements.map((resource) => totalResource(simulation, resource));
          const hasEquipment = stocks.every((amount) => amount >= 1);
          const enabled = canRecruitUnit(unitClass, simulation.unemployed, stocks[0] ?? 1, gameOutcome, simulation.gold) &&
            hasEquipment && simulation.villagers.some((villager) => villager.status === "idle") && (unitClass!=="knights"||!!availableStable()) && !paused;
          const gear = recipe.requirements.map((resource, index) => RESOURCE_DEFINITIONS[resource].name + ": " + wholeStock(stocks[index] ?? 0)).join(" · ")+(unitClass==="knights"?" · Koń: "+(availableStable()?"✓":"brak"):"");
          return '<div class="dialog-row"><span>' + recruitPicker + '<small>' + (gear ? gear + ' · ' : '') + recipe.goldCost + ' zł</small></span>' +
            '<button type="button" data-recruit-unit="' + unitClass + '" data-recruit-building="' + entity.id + '"' + (enabled ? '' : ' disabled') + '>ZWERBUJ</button></div>';
        }).join("") +
        '<p class="dialog-note">Rekrutacja zużywa jednego bezrobotnego, złoto oraz wymagane wyposażenie.</p></div>'
      : '';
    const mercenaryMarkup = entity.id.startsWith("mercenary-camp-")
      ? '<div class="worksite-controls"><div class="selection-meta">OBÓZ NAJEMNIKÓW · ZŁOTO</div>' +
        [recruitType].map((unitClass) => {
          const recipe = RECRUITMENT_RECIPES[unitClass];
          if (recipe.source !== "mercenary") return "";
          const mercenaryClass = unitClass as MercenaryUnitClass;
          const enabled = canHireMercenary(mercenaryClass, simulation.gold, gameOutcome, simulation.unemployed) && simulation.villagers.some(v=>v.status==="idle") && !paused;
          return '<div class="dialog-row"><span>' + recruitPicker + '</span>' +
            '<button type="button" data-hire-mercenary="' + mercenaryClass + '" data-camp-id="' + entity.id + '"' + (enabled ? '' : ' disabled') + '>' + recipe.goldCost + ' ZŁ</button></div>';
        }).join("") +
        '<p class="dialog-note">Najemnicy zużywają po jednym bezrobotnym, ale nie wyposażenie.</p></div>'
      : '';
    const botEconomyMarkup = entity.id === "enemy-stockpile"
      ? '<div class="selection-meta">ZAPASY BOTLORDA <b>' +
        wholeStock(botEconomy.gold) + ' ZŁ · ' + wholeStock(botEconomy.wood) + ' DREWNA · ' +
        wholeStock(botEconomy.stone) + ' KAMIENIA · ' + wholeStock(botEconomy.population) + ' LUDZI</b></div>'
      : '';
    const moatWorkMarkup = entity.fortificationKind === "moat-plan" || entity.fortificationKind === "moat"
      ? '<div class="selection-meta">' + (entity.fortificationKind === "moat-plan" ? 'KOPANIE FOSY' : 'ZASYPUWANIE FOSY') +
        ' <b>' + wholeProgress(entity.workProgress ?? 0) + '% · ' +
        entities.filter((unit) => unit.moatWorkTargetId === entity.id).length + ' PRACUJĄCYCH</b></div>'
      : '';
    const gateMarkup = entity.fortificationKind === "gate-small" || entity.fortificationKind === "gate-large" || entity.fortificationKind === "drawbridge"
      ? '<div class="worksite-controls"><div class="selection-meta">BRAMA · KONTROLA PRZEJŚCIA</div><button type="button" data-gate-toggle="' + entity.id + '"' + (paused ? ' disabled' : '') + '>' +
        (entity.gateOpen ? 'ZAMKNIJ BRAMĘ' : 'OTWÓRZ BRAMĘ') + '</button><button type="button" data-gate-auto="' + entity.id + '"' + (paused ? ' disabled' : '') + '>' +
        (entity.gateAutoClose === false ? 'WŁĄCZ AUTOZAMYKANIE' : 'WYŁĄCZ AUTOZAMYKANIE') + '</button><p class="dialog-note">' +
        (entity.gateAutoClose === false ? 'Automatyczne zamykanie jest wyłączone.' : 'Brama zamknie się, gdy zbliży się wrogi oddział.') + '</p></div>'
      : '';

    const serviceMarkup = specialPanel(entity);
    if (entity.kind === "building") {
      const overview = '<div class="building-overview"><div class="selection-meta">❤ <b>' +
        healthPercent(health) + '%</b> · ' + entity.role + '</div><p>' + entity.description + '</p></div>';
      const sections = [
        ["⚖ Handel", marketMarkup(false)], ["↻ Progi handlu", marketMarkup(true)], ["⚑ Werbunek", barracksMarkup || mercenaryMarkup],
        ["⚒ Produkcja", worksiteMarkup], ["▤ Zapasy", storageMarkup || botEconomyMarkup],
        ["♨ Racje", rationMarkup], ["▣ Brama", gateMarkup], ["▨ Fosa", moatWorkMarkup],
        ["⚙ Funkcja", serviceMarkup], ["＋ Naprawa", repairMarkup], ["ⓘ Informacje", overview]
      ].filter(([, markup]) => markup);
      const current = sections.find(([label]) => label === inspectedBuildingSection) ?? sections[0]!;
      inspectedBuildingSection = current[0]!;
      contextTitle.textContent = entity.name;
      contextSubtitle.textContent = entity.description;
      buildingSection.replaceChildren(...sections.map(([label]) => new Option(label, label)));
      buildingSection.value = inspectedBuildingSection;
      buildingSection.hidden = sections.length < 2;
      contextContent.classList.add("building-inspector");
      contextContent.innerHTML = current[1]!;
    }
  }

  const marketPicker = contextContent.querySelector<HTMLSelectElement>("[data-market-picker]");
  marketPicker?.addEventListener("change", () => {
    inspectedMarketResource = marketPicker.value as ResourceId;
    renderSelectionPanel();
    contextContent.querySelector<HTMLSelectElement>("[data-market-picker]")?.focus({ preventScroll: true });
  });
  const recruitPicker = contextContent.querySelector<HTMLSelectElement>("[data-recruit-picker]");
  recruitPicker?.addEventListener("change", () => {
    inspectedRecruit = recruitPicker.value;
    renderSelectionPanel();
    contextContent.querySelector<HTMLSelectElement>("[data-recruit-picker]")?.focus({ preventScroll: true });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-stance]").forEach((button) => {
    button.addEventListener("click", () => {
      const stance = button.dataset.stance;
      if (stance === "stand-ground" || stance === "defensive" || stance === "aggressive") setUnitStance(stance);
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-command]").forEach((button) => {
    button.addEventListener("click", () => runSelectionCommand(button.dataset.command ?? ""));
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-worksite-toggle]").forEach((button) => {
    button.addEventListener("click", () => toggleWorksite(button.dataset.worksiteToggle ?? ""));
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-storage-expand]").forEach((button) => {
    button.addEventListener("click", () => expandSelectedStorage(button.dataset.storageExpand ?? ""));
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-production-variant]").forEach((button) => {
    button.addEventListener("click", () => {
      if (paused) { setStatus("Gra jest wstrzymana — zmiana produkcji jest niedostępna."); return; }
      const site = simulation.worksites.find((candidate) => candidate.id === button.dataset.worksiteId);
      const variant = button.dataset.productionVariant as ResourceId | undefined;
      if (!site || !variant || !["bow", "crossbow", "spear", "pike", "mace", "sword"].includes(variant)) return;
      if (site.pendingOutput || site.pendingOutputs?.length || simulation.villagers.some((villager) => villager.worksiteId === site.id && villager.cargo?.length)) {
        setStatus("Zakończ bieżącą dostawę przed zmianą rodzaju produkowanej broni."); return;
      }
      site.outputVariant = variant;
      renderSelectionPanel();
      setStatus("Zmieniono produkowany towar na: " + (variantNamesForMain[variant] ?? variant) + ".");
    });
  });
  contextContent.querySelector("[data-special-action]")?.addEventListener("click",()=>{const entity=allSelected()[0];if(entity&&!paused)specialAction(entity);});
  contextContent.querySelector("[data-building-repair]")?.addEventListener("click", () => {
    const target = allSelected()[0];
    if (target) repairBuilding(target);
  });
  const rationSelect = contextContent.querySelector<HTMLSelectElement>("[data-granary-ration]");
  rationSelect?.addEventListener("change", () => {
    if (!paused && gameOutcome === "playing") setRation(Number(rationSelect.value));
  });
  contextContent.querySelectorAll<HTMLInputElement>("[data-market-threshold]").forEach((input) => {
    input.addEventListener("change", () => {
      if (paused || gameOutcome !== "playing") return;
      const resource = input.dataset.marketResource as ResourceId;
      const direction = input.dataset.marketThreshold;
      if (direction !== "buy" && direction !== "sell") return;
      const next = { ...marketThresholds[resource] };
      const target = input.value === "" ? undefined : input.valueAsNumber;
      next[direction] = target;
      if (!input.validity.valid || (next.buy !== undefined && next.sell !== undefined && next.buy > next.sell)) {
        input.value = String(marketThresholds[resource]?.[direction] ?? "");
        setStatus("Podaj całkowity próg w zakresie 0–" + MARKET_TARGET_MAX + ". Próg zakupu musi być dodatni i nie może przekraczać progu sprzedaży.");
        return;
      }
      if (next.buy === undefined && next.sell === undefined) delete marketThresholds[resource];
      else marketThresholds[resource] = next;
      setStatus("Zapisano próg handlu dla towaru: " + RESOURCE_DEFINITIONS[resource].name + ".");
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-market-direction]").forEach((button) => {
    button.addEventListener("click", () => {
      if (paused) { setStatus("Gra jest wstrzymana — handel jest niedostępny."); return; }
      const resource = button.dataset.marketResource as ResourceId | undefined;
      const direction = button.dataset.marketDirection;
      const quantity = Number(button.dataset.marketQuantity);
      if (!resource || (direction !== "buy" && direction !== "sell")) return;
      const result = tradeAtMarket(simulation.logistics, simulation.gold, resource, quantity, direction);
      simulation.gold = result.gold;
      syncResourceCounters(simulation);
      setResources();
      renderSelectionPanel();
      setStatus(result.message);
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-gate-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      if (paused) return;
      const gate = entities.find((candidate) => candidate.id === button.dataset.gateToggle);
      if (!gate || !gate.fortificationKind) return;
      if (gate.gateOpen && entities.some(unit=>unit.kind==="unit"&&unit.health>0&&worldToCell(world.grid,unit)?.col===gate.gridCol&&worldToCell(world.grid,unit)?.row===gate.gridRow)) {
        setStatus("Poczekaj, aż jednostki opuszczą pole bramy."); return;
      }
      if (setFortificationGate(world.grid, gate, gate.gateOpen !== true)) {
        renderMinimap();
        updateSelection();
        setStatus(gate.gateOpen ? "Brama otwarta — jednostki mogą przejść." : "Brama zamknięta — przejście zablokowane.");
      }
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-gate-auto]").forEach((button) => {
    button.addEventListener("click", () => {
      if (paused) return;
      const gate = entities.find((candidate) => candidate.id === button.dataset.gateAuto);
      if (!gate || (gate.fortificationKind !== "gate-small" && gate.fortificationKind !== "gate-large" && gate.fortificationKind !== "drawbridge")) return;
      gate.gateAutoClose = gate.gateAutoClose === false;
      updateSelection();
      setStatus(gate.gateAutoClose ? "Automatyczne zamykanie bramy włączone." : "Automatyczne zamykanie bramy wyłączone.");
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-recruit-unit]").forEach((button) => {
    button.addEventListener("click", () => {
      const unitClass = button.dataset.recruitUnit as RecruitableUnitClass | undefined;
      if (unitClass && Object.hasOwn(RECRUITMENT_RECIPES, unitClass)) recruitAtBarracks(unitClass, button.dataset.recruitBuilding);
    });
  });
  contextContent.querySelectorAll<HTMLButtonElement>("[data-hire-mercenary]").forEach((button) => {
    button.addEventListener("click", () => {
      const unitClass = button.dataset.hireMercenary as MercenaryUnitClass | undefined;
      const campId = button.dataset.campId;
      if (unitClass && campId && Object.hasOwn(RECRUITMENT_RECIPES, unitClass)) recruitAtMercenaryCamp(unitClass, campId);
    });
  });

}

function expandSelectedStorage(storageId: string): void {
  if (paused) { setStatus("Gra jest wstrzymana — rozbudowa magazynu jest niedostępna."); return; }
  const storage = simulation.logistics.storages.find((candidate) => candidate.id === storageId);
  const storageEntity = entities.find((entity) => entity.id === storageId);
  if (!storage || !storageEntity) return;
  if (totalResource(simulation, "wood") < STORAGE_MODULE_COST.wood || totalResource(simulation, "stone") < STORAGE_MODULE_COST.stone) {
    setStatus("Rozbudowa wymaga " + STORAGE_MODULE_COST.wood + " drewna i " + STORAGE_MODULE_COST.stone + " kamienia w Składzie.");
    return;
  }
  const parentTile = worldToCell(world.grid, storage);
  if (!parentTile) { setStatus("Nie można rozbudować magazynu poza siatką mapy."); return; }
  const attachedModules = [...placedStructures.entries()]
    .filter(([, record]) => record.storageModuleId === storageId)
    .map(([id]) => entities.find((entity) => entity.id === id))
    .filter((entity): entity is GameEntity => !!entity);
  const anchors = [storageEntity, ...attachedModules];
  const candidatePoints: { footprint: FootprintPlacement; distance: number }[] = [];
  const moduleSize = buildingFootprintForId(storage.type + "-module");
  for (const anchorEntity of anchors) {
    const anchorCol = anchorEntity.footprintCol ?? worldToCell(world.grid, anchorEntity)?.col;
    const anchorRow = anchorEntity.footprintRow ?? worldToCell(world.grid, anchorEntity)?.row;
    const anchorWidth = anchorEntity.footprintWidth ?? buildingFootprintForId(anchorEntity.id).width;
    const anchorHeight = anchorEntity.footprintHeight ?? buildingFootprintForId(anchorEntity.id).height;
    if (anchorCol === undefined || anchorRow === undefined) continue;
    const candidates: { col: number; row: number }[] = [];
    for (let offset = 0; offset <= anchorWidth - moduleSize.width; offset += 1) {
      candidates.push(
        { col: anchorCol + offset, row: anchorRow - moduleSize.height },
        { col: anchorCol + offset, row: anchorRow + anchorHeight }
      );
    }
    for (let offset = 0; offset <= anchorHeight - moduleSize.height; offset += 1) {
      candidates.push(
        { col: anchorCol - moduleSize.width, row: anchorRow + offset },
        { col: anchorCol + anchorWidth, row: anchorRow + offset }
      );
    }
    for (const candidate of candidates) {
      const footprint = resolveFootprintPlacement(world.grid, candidate.col, candidate.row, moduleSize);
      if (!footprint || hasUnitInsideFootprint(footprint)) continue;
      candidatePoints.push({
        footprint,
        distance: Math.hypot(footprint.center.x - anchorEntity.x, footprint.center.y - anchorEntity.y)
      });
    }
  }
  candidatePoints.sort((a, b) => a.distance - b.distance);
  const candidate = candidatePoints[0];
  const point = candidate?.footprint.center;
  if (!point) { setStatus("Brak wolnego pola bezpośrednio obok magazynu. Oczyść teren przed rozbudową."); return; }
  if (totalResource(simulation, "wood") < STORAGE_MODULE_COST.wood || totalResource(simulation, "stone") < STORAGE_MODULE_COST.stone) {
    setStatus("Rozbudowa wymaga obu surowców w Składzie.");
    return;
  }
  spendStoredResource(simulation, "wood", STORAGE_MODULE_COST.wood);
  spendStoredResource(simulation, "stone", STORAGE_MODULE_COST.stone);
  stage4BuildingCounter += 1;
  const module = createStorageBuilding(world.layers.structures, storage.type, stage4BuildingCounter, point.x, point.y, true);
  if (!candidate || !registerBuildingFootprint(module, candidate.footprint)) {
    module.group.destroy({ children: true });
    depositStoredResource(simulation, "stockpile", "wood", STORAGE_MODULE_COST.wood);
    depositStoredResource(simulation, "stockpile", "stone", STORAGE_MODULE_COST.stone);
    setResources();
    setStatus("Nie udało się dołączyć modułu do wolnej krawędzi magazynu.");
    return;
  }
  expandStorage(storage, STORAGE_MODULE_CAPACITY);
  entities.push(module);
  placedStructures.set(module.id, { wood: STORAGE_MODULE_COST.wood, stone: STORAGE_MODULE_COST.stone, gold: 0, storageModuleId: storage.id, storageModuleSlots: STORAGE_MODULE_CAPACITY });
  undoStack.push(module.id);
  setResources();
  renderMinimap();
  updateSelection();
  setStatus("Dostawiono moduł magazynu. Pojemność " + storage.capacitySlots + " pól.");
}

function toggleWorksite(worksiteId: string): void {
  if (paused) { setStatus("Gra jest wstrzymana — nie można zmieniać pracy budynku."); return; }
  const site = simulation.worksites.find((candidate) => candidate.id === worksiteId);
  if (!site) return;
  const linkedOx = site.productionType === "quarry"
    ? simulation.worksites.find((candidate) => candidate.oxTetherFor === site.id)
    : undefined;
  const hasCargo = simulation.villagers.some((villager) =>
    (villager.worksiteId === worksiteId || villager.worksiteId === linkedOx?.id || villager.returnWorksiteId === worksiteId) && !!villager.cargo?.length
  );
  if (site.enabled !== false && hasCargo) { setStatus("Pracownik niesie towar — poczekaj na zakończenie dostawy."); return; }
  const resume = site.enabled === false;
  if (!setWorksiteEnabled(simulation, worksiteId, resume)) return;
  if (linkedOx) setWorksiteEnabled(simulation, linkedOx.id, resume);
  if (site.oxTetherFor) {
    const quarry = simulation.worksites.find((candidate) => candidate.id === site.oxTetherFor);
    if (quarry) setWorksiteEnabled(simulation, quarry.id, resume);
  }
  updateVillagerVisuals(0);
  updateSelection();
  setStatus(resume
    ? "Wznowiono pracę budynku. Wolni chłopi zostaną przydzieleni automatycznie."
    : "Wstrzymano pracę budynku. Pracownicy wracają do ogniska.");
}

function updateSelection(): void {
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
      zoom,flat:flatProjection,
    },
    world.grid,
    flattenLatched || temporaryFlatten
  );
}

function findEntityAt(x:number,y:number,screen?:{x:number;y:number}):GameEntity|null {
  const camera=selectionCamera();
  const point=screen??worldToViewport({x,y},camera);
  const unit=screen ? pickVisibleUnit(entities.filter(e=>e.group.visible),world.grid,camera,flattenLatched||temporaryFlatten,point,
    Math.max(10,cellSizeForDensity(effulgence.getSettings().density)[1]*1.05,12.5*zoom)) : null;
  if(unit)return unit;
  // Buildings are picked by their reserved area rather than a fixed circular radius.
  for(let i=entities.length-1;i>=0;i--){
    const e=entities[i]!;
    if(e.kind!=="building"||e.health<=0)continue;
    const f=selectionFootprint(e,world.grid);
    if(x>=f.left&&x<f.right&&y>=f.top&&y<f.bottom)return e;
  }
  return null;
}

function showMobileSelection(): void {
  if (selectedIds.size && matchMedia("(max-width:760px)").matches) setMobilePanel("selected");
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
    ? "Zaznaczono " + hits.length + " jednostek. LPM na mapie wydaje rozkaz ruchu lub ataku."
    : additive || toggle ? "Nie znaleziono kolejnych jednostek w zaznaczonym obszarze." : "Pusty obszar — zaznaczenie wyczyszczone.");
}
function selectClickedEntity(entity: GameEntity, additive: boolean, toggle: boolean): void {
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
    if (lastClick?.id === entity.id && now - lastClick.at < 360) {
      const camera = {
        position: { x: worldRoot.position.x, y: worldRoot.position.y },
        pivot: MAP_PIVOT,
        zoom,flat:flatProjection,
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
    lastClick = { id: entity.id, at: now };
  } else {
    lastClick = null;
  }
  setStatus(`Wybrano: ${entity.name}.`);
}

function setMoveOrder(unit: GameEntity, x: number, y: number, queued: boolean): boolean {
  leaveGarrison(unit);
  if (unit.attackTargetId || unit.stanceReturnTarget || unit.attackMoveTarget || unit.moatWorkTargetId) clearMovementOrder(unit);
  resetCombatTarget(unit);
  unit.attackMoveTarget = undefined;
  unit.moatWorkTargetId = undefined;
  unit.moatWorkMode = undefined;
  unit.stanceReturnTarget = undefined;
  unit.holdPosition = false;
  enqueueMovementOrder(unit, {x,y}, queued);
  return true;
}

function issueFormationOrder(x: number, y: number, queued: boolean): void {
  if(networkRuntime){const ids=selectedUnits().slice(0,64).map(u=>u.id);if(ids.length)void sendNetwork({type:"move",ids,x,y});return;}
  if (paused) { setStatus("Gra jest wstrzymana — wznów symulację, aby wydawać rozkazy."); return; }
  const units = selectedUnits();
  if (!units.length) { setStatus("Najpierw zaznacz własne jednostki."); return; }
  const slots = formationDestinations(world.grid, units, {x,y});
  for (const {unit,point} of slots) setMoveOrder(unit,point.x,point.y,queued);
  setStatus(slots.length === units.length
    ? (queued ? "Dodano rozkaz do kolejki: " : "Rozkaz marszu: ") + slots.length + " jednostek."
    : "Wolne miejsca w formacji: " + slots.length + "/" + units.length + ".");
}

function issueAttackOrder(target: GameEntity): void {
  if(networkRuntime){const ids=selectedUnits().slice(0,64).map(u=>u.id);if(ids.length)void sendNetwork({type:"attack",ids,target:target.id});return;}
  if (paused) { setStatus("Gra jest wstrzymana — wznów symulację, aby wydawać rozkazy."); return; }
  const units = selectedUnits();
  if (units.length === 0) {
    setStatus("Zaznacz własne jednostki, aby wydać rozkaz ataku.");
    return;
  }
  for (const unit of units) {
    if(unit.garrisonId&&canStrike(world.grid,unit,target)){resetCombatTarget(unit);unit.attackTargetId=target.id;unit.holdPosition=true;continue;}
    leaveGarrison(unit);
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.attackTargetId = target.id;
    unit.attackMoveTarget = undefined;
    unit.stanceReturnTarget = undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
    unit.holdPosition = false;
  }
  setStatus(`Rozkaz ataku: ${units.length} jednostek atakuje ${target.name}.`);
}

function issueAttackMove(x: number, y: number): void {
  if(networkRuntime){issueFormationOrder(x,y,false);setMode("select");return;}
  if (paused) { setStatus("Gra jest wstrzymana — wznów symulację, aby wydawać rozkazy."); setMode("select"); return; }
  const units = selectedUnits();
  if (units.length === 0) {
    setStatus("Najpierw zaznacz własne jednostki.");
    setMode("select");
    return;
  }
  const slots = formationDestinations(world.grid, units, {x,y});
  for (const {unit,point} of slots) {
    leaveGarrison(unit);
    clearMovementOrder(unit);
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    resetCombatTarget(unit);
    unit.holdPosition = false;
    if (unit.stance === "stand-ground") unit.stance = "defensive";
    unit.stanceReturnTarget = undefined;
    unit.attackMoveTarget = point;
    unit.pathRetryCooldown = 0;
  }
  setStatus("Atak w ruchu: " + slots.length + "/" + units.length + " jednostek.");
  setMode("select");
}

function stopUnits(): void {
  if (paused) { setStatus("Gra jest wstrzymana — rozkazy są niedostępne."); return; }
  for (const unit of selectedUnits()) {
    unit.garrisonTargetId=undefined;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moveTarget = undefined;
    unit.attackMoveTarget = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.movementQueue = [];
    unit.holdPosition = false;
    unit.stance = "defensive";
    unit.stanceReturnTarget = undefined;
  }
  updateSelection();
  setStatus("Rozkaz STOP: wybrane jednostki zatrzymały się.");
}

function setUnitStance(stance: "stand-ground" | "defensive" | "aggressive"): void {
  if (paused) { setStatus("Gra jest wstrzymana — zmiana postaw jest niedostępna."); return; }
  const units = selectedUnits();
  if (units.length === 0) { setStatus("Najpierw zaznacz własne jednostki."); return; }
  for (const unit of units) {
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    clearMovementOrder(unit);
    resetCombatTarget(unit);
    unit.attackMoveTarget = undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
    unit.garrisonTargetId=undefined;
    unit.stance = stance;
    unit.holdPosition = !!unit.garrisonId || stance === "stand-ground";
    unit.stanceReturnTarget = stance === "stand-ground" ? undefined : { x: unit.x, y: unit.y };
  }
  const labels = {
    "stand-ground": "Utrzymać pozycję",
    defensive: "Postawa obronna",
    aggressive: "Postawa agresywna"
  };
  updateSelection();
  setStatus(labels[stance] + ": zmieniono postawę " + units.length + " jednostek.");
}

function holdUnits(): void {
  setUnitStance("stand-ground");
}

function runSelectionCommand(command: string): void {
  if (command === "stop") stopUnits();
  else if (command === "hold") holdUnits();
  else if (command === "attack-move") setMode("attack-move");
}


const STAGE4_STORAGE_TYPES: Record<string, StorageType> = { stockpile: "stockpile", granary: "granary", armory: "armory" };
const STAGE4_PRODUCTION_TYPES = Object.keys(PRODUCTION_RECIPES) as ProductionType[];
const STAGE4_BUILDING_IDS = ["stockpile", "granary", "armory", "market", "ox-tether", ...STAGE4_PRODUCTION_TYPES];
const FORTIFICATION_BUILDING_IDS = ["wall-high", "wall-low", "gate-small", "gate-large", "moat-plan", "bridge", "drawbridge"];
const FORTIFICATION_KIND_BY_ITEM: Record<string, FortificationKind> = {
  "wall-high": "wall-high", "wall-low": "wall-low",
  "gate-small": "gate-small", "gate-large": "gate-large", "moat-plan": "moat-plan",
  bridge: "bridge", drawbridge:"drawbridge"
};

function findProductionSource(type: ProductionType, point: { x: number; y: number }): { x: number; y: number } | null {
  const recipe = PRODUCTION_RECIPES[type];
  if (recipe.source === "none") return point;
  if (recipe.source === "deer") {
    const nearest = [...activeMap.hunting].sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];
    return nearest && Math.hypot(nearest.x - point.x, nearest.y - point.y) <= recipe.sourceRange ? nearest : null;
  }
  if (recipe.source === "forest") {
    const nearest = world.grid.tiles.filter((tile) => tile.terrain === "forest" && tile.walkable)
      .map((tile) => worldPositionForCell(world.grid, tile.col, tile.row))
      .filter((candidate): candidate is { x: number; y: number } => !!candidate)
      .sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];
    return nearest && Math.hypot(nearest.x - point.x, nearest.y - point.y) <= recipe.sourceRange ? nearest : null;
  }
  const tile = worldToCell(world.grid, point);
  if (!tile || tile.terrain !== recipe.source) return null;
  return worldPositionForCell(world.grid, tile.col, tile.row);
}

function stage4PlacementPoint(itemId: string, x: number, y: number): { point: { x: number; y: number }; source?: { x: number; y: number }; footprint: FootprintPlacement } | null {
  if (x < 40 || y < 40 || x > WORLD_SIZE.width - 40 || y > WORLD_SIZE.height - 40) return null;
  const tile = worldToCell(world.grid, { x, y });
  const probe = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
  if (!tile || !probe || !tile.walkable) return null;

  const storageType = STAGE4_STORAGE_TYPES[itemId];
  let source: { x: number; y: number } | undefined;
  let allowedTerrain = buildingAllowedTerrainForId(itemId);
  if (storageType || itemId === "market" || itemId === "ox-tether") {
    if (!tile.buildable) return null;
  } else {
    const productionType = itemId as ProductionType;
    if (!(productionType in PRODUCTION_RECIPES)) return null;
    const foundSource = findProductionSource(productionType, probe);
    if (!foundSource) return null;
    source = foundSource;
    const sourceKind = PRODUCTION_RECIPES[productionType].source;
    if (["stone", "iron", "tar", "oasis"].includes(sourceKind) && tile.terrain !== sourceKind) return null;
    if (!["stone", "iron", "tar", "oasis"].includes(sourceKind) && !tile.buildable) return null;
    if (sourceKind === "stone" || sourceKind === "iron" || sourceKind === "tar" || sourceKind === "oasis") {
      allowedTerrain = sourceKind;
    }
  }

  if (itemId === "ox-tether" && !simulation.worksites.some((site) =>
    site.productionType === "quarry" && Math.hypot(site.x - probe.x, site.y - probe.y) <= 150
  )) return null;

  const footprint = resolveFootprintPlacement(
    world.grid, tile.col, tile.row, buildingFootprintForId(itemId), allowedTerrain
  );
  if (!footprint || hasUnitInsideFootprint(footprint)) return null;
  return { point: footprint.center, source, footprint };
}

function placeStage4Building(itemId: string, x: number, y: number): void {
  if (paused) { setStatus("Gra jest wstrzymana — budowanie jest niedostępne."); return; }
  const cost = STAGE4_BUILD_COSTS[itemId];
  const placement = stage4PlacementPoint(itemId, x, y);
  if (!cost || !placement) {
    setStatus("Nieprawidłowe miejsce. Sprawdź wymagany teren, złoże, oazę lub wolne miejsce obok innych budynków.");
    return;
  }
  if (totalResource(simulation, "wood") < cost.wood || totalResource(simulation, "stone") < cost.stone || simulation.gold < cost.gold) {
    setStatus("Brakuje surowców w Składzie lub złota w skarbcu.");
    return;
  }
  if (cost.wood && !spendStoredResource(simulation, "wood", cost.wood)) return;
  if (cost.stone && !spendStoredResource(simulation, "stone", cost.stone)) {
    if (cost.wood) depositStoredResource(simulation, "stockpile", "wood", cost.wood);
    setResources();
    return;
  }
  simulation.gold -= cost.gold;
  stage4BuildingCounter += 1;
  let building: GameEntity;
  const storageType = STAGE4_STORAGE_TYPES[itemId];
  const record: PlacedStructureCost = { wood: cost.wood, stone: cost.stone, gold: cost.gold };
  if (storageType) {
    building = createStorageBuilding(world.layers.structures, storageType, stage4BuildingCounter, placement.point.x, placement.point.y);
    if (!addStorageBuilding(simulation, {
      id: building.id, type: storageType, x: building.x, y: building.y,
      capacitySlots: DEFAULT_STORAGE_CAPACITY, moduleCount: 0, inventory: {}
    })) {
      building.group.destroy({ children: true });
      setStatus("Nie udało się utworzyć magazynu o tym identyfikatorze.");
      return;
    }
    record.storageId = building.id;
    entities.push(building);
  } else {
    building = createProductionBuilding(world.layers.structures, itemId as LogisticsBuildingType, stage4BuildingCounter, placement.point.x, placement.point.y);
    entities.push(building);
    if (itemId === "ox-tether") {
      const quarry = simulation.worksites
        .filter((site) => site.productionType === "quarry")
        .sort((a, b) => Math.hypot(a.x - building.x, a.y - building.y) - Math.hypot(b.x - building.x, b.y - building.y))[0];
      if (!quarry) { entities.pop(); building.group.destroy({ children: true }); setStatus("Najpierw postaw kamieniołom."); return; }
      addWorksite(simulation, { id: building.id, kind: "production", requiredWorkers: 1, workerIds: [], x: building.x, y: building.y, oxTetherFor: quarry.id });
      record.worksiteId = building.id;
    } else if (itemId !== "market") {
      const productionType = itemId as ProductionType;
      const recipe = PRODUCTION_RECIPES[productionType];
      addWorksite(simulation, {
        id: building.id, kind: "production", requiredWorkers: recipe.workers, workerIds: [],
        enabled: true, x: building.x, y: building.y, productionType,
        productionProgress: 0, inputBuffer: {}, sourceX: placement.source?.x, sourceY: placement.source?.y
      });
      record.worksiteId = building.id;
    }
  }
  if (!registerBuildingFootprint(building, placement.footprint)) {
    const index = entities.indexOf(building);
    if (index >= 0) entities.splice(index, 1);
    building.group.destroy({ children: true });
    if (cost.wood) depositStoredResource(simulation, "stockpile", "wood", cost.wood);
    if (cost.stone) depositStoredResource(simulation, "stockpile", "stone", cost.stone);
    simulation.gold += cost.gold;
    if (storageType) removeStorage(simulation.logistics, building.id);
    setResources();
    setStatus("Nie udało się zarezerwować pól pod budynek; zwrócono surowce.");
    return;
  }
  placedStructures.set(building.id, record);
  undoStack.push(building.id);
  syncResourceCounters(simulation);
  updateVillagerVisuals(0);
  setResources();
  replaceSelection([building]);
  setMode("select");
  renderMinimap();
  const note = storageType
    ? "Utworzono fizyczny magazyn. Pojemność początkowa: " + DEFAULT_STORAGE_CAPACITY + " pól."
    : itemId === "market" ? "Ustaw progi automatycznego zakupu i sprzedaży w panelu targowiska." : "Załoga została przydzielona. Produkcja czeka na surowce i wolne miejsce w magazynie.";
  setStatus(building.name + " wzniesiono. " + note);
}


function placeFortification(itemId: string, x: number, y: number): void {
  if (paused || gameOutcome !== "playing") { setStatus("Fortyfikacje można stawiać wyłącznie w aktywnej rozgrywce."); return; }
  const kind = FORTIFICATION_KIND_BY_ITEM[itemId];
  if (!kind) return;
  const tile = worldToCell(world.grid, { x, y });
  const point = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
  if (!tile || !point || !canPlaceFortification(world.grid, tile.col, tile.row, kind) ||
      (kind === "moat-plan" && !isDiggableTerrain(tile.terrain)) ||
      ((kind === "bridge" || kind === "drawbridge") && !isMoatBridgeSite(tile.col, tile.row))) {
    setStatus(kind === "moat-plan"
      ? "Plan fosy wymaga wolnego pola suchego gruntu."
      : kind === "bridge"
        ? "Most można położyć tylko na wykopanej fosie."
        : "Fortyfikacja wymaga wolnego, przechodniego pola możliwego do zabudowy.");
    return;
  }
  if (isFortificationSiteOccupied(kind, tile, point)) {
    setStatus("To pole jest już zajęte.");
    return;
  }
  const cost = FORTIFICATION_COSTS[kind];
  if (totalResource(simulation, "wood") < cost.wood || totalResource(simulation, "stone") < cost.stone || simulation.gold < cost.gold) {
    setStatus("Brakuje surowców w fizycznym Składzie.");
    return;
  }
  if (cost.wood && !spendStoredResource(simulation, "wood", cost.wood)) return;
  if (cost.stone && !spendStoredResource(simulation, "stone", cost.stone)) {
    if (cost.wood) depositStoredResource(simulation, "stockpile", "wood", cost.wood);
    setResources();
    return;
  }
  simulation.gold -= cost.gold;
  fortificationCounter += 1;
  const id = kind === "moat" ? "moat-" + fortificationCounter : kind + "-" + fortificationCounter;
  const fortified = createFortification(world.layers.structures, world.grid, id, kind, tile.col, tile.row);
  if (!fortified) {
    if (cost.wood) depositStoredResource(simulation, "stockpile", "wood", cost.wood);
    if (cost.stone) depositStoredResource(simulation, "stockpile", "stone", cost.stone);
    simulation.gold += cost.gold;
    fortificationCounter -= 1;
    setResources();
    setStatus("Nie udało się utworzyć fortyfikacji; surowce zwrócono.");
    return;
  }
  entities.push(fortified);
  if (kind === "moat-plan" || kind === "moat") invalidateTerrainVisuals();
  if (kind === "bridge" || kind === "drawbridge") {
    const moat = entities.find((entity) => entity.fortificationKind === "moat" &&
      entity.gridCol === tile.col && entity.gridRow === tile.row);
    if (moat) finishMoatWork(moat.id);
  }
  placedStructures.set(id, { wood: cost.wood, stone: cost.stone, gold: cost.gold });
  undoStack.push(id);
  syncResourceCounters(simulation);
  setResources();
  replaceSelection([fortified]);
  setMode("select");
  renderMinimap();
  setStatus(kind === "moat-plan"
    ? "Wyznaczono pole fosy. Zaznacz włóczników, pałkarzy lub niewolników i kliknij plan, aby rozpocząć kopanie."
    : kind === "bridge"
      ? "Wzniesiono most. Ruch przez wykopaną fosę jest ponownie otwarty."
      : fortified.name + " wzniesiono. Odcinek blokuje ruch na zajętym polu siatki.");
}

function wallAt(point:{x:number;y:number}):GameEntity|undefined {
  const tile=worldToCell(world.grid,point);
  return entities.find(e=>e.team==="player"&&e.health>0&&e.gridCol===tile?.col&&e.gridRow===tile?.row&&(e.fortificationKind==="wall-high"||e.fortificationKind==="wall-low"));
}
function canPlaceSpecial(type:string,point:{x:number;y:number}):boolean {
  const spec=specialSpec(type), footprint=resolveStructureFootprint(type,point);
  if(!spec||!footprint||hasUnitInsideFootprint(footprint))return false;
  if(type==="stairs"&&!entities.some(e=>e.team==="player"&&e.health>0&&(e.fortificationKind==="wall-high"||e.fortificationKind==="wall-low")&&distance(e,footprint.center)<=world.grid.tileWidth*1.1))return false;
  return totalResource(simulation,"wood")>=spec.wood&&totalResource(simulation,"stone")>=spec.stone&&simulation.gold>=spec.gold&&(type!=="tar-pit"||totalResource(simulation,"pitch")>=1);
}
function placeSpecialBuilding(type:SpecialBuildingType,point:{x:number;y:number}):void {
  if(paused||gameOutcome!=="playing"||!canPlaceSpecial(type,point)){setStatus("Brak miejsca, surowców lub wymaganej sąsiedniej fortyfikacji.");return;}
  const spec=specialSpec(type)!, footprint=resolveStructureFootprint(type,point)!;
  const building=createSpecialBuilding(world.layers.structures,type,++specialBuildingCounter,footprint.center.x,footprint.center.y);
  if(!registerBuildingFootprint(building,footprint)){building.group.destroy({children:true});return;}
  const costs:[ResourceId,number][]=[["wood",spec.wood],["stone",spec.stone],["pitch",type==="tar-pit"?1:0]];
  const spent:[ResourceId,number][]=[];
  for(const [resource,amount] of costs){
    if(!amount)continue;
    if(!spendStoredResource(simulation,resource,amount)){
      for(const [r,n] of spent)storeResource(simulation,"stockpile",r,n);
      releaseBuildingFootprint(world.grid,building);building.group.destroy({children:true});setResources();return;
    }
    spent.push([resource,amount]);
  }
  simulation.gold-=spec.gold;
  entities.push(building);placedStructures.set(building.id,{wood:spec.wood,stone:spec.stone,gold:spec.gold});
  undoStack.push(building.id);syncResourceCounters(simulation);setResources();replaceSelection([building]);setMode("select");renderMinimap();
  setStatus(building.name+" wzniesiono. "+spec.note);
}
function paintCrenellations(wall:GameEntity):void {
  addGlyph(wall.group,{char:"▦",x:0,y:-4,size:14,color:"#e2ddcb",material:"building",weight:"bold",visualLift:8});
}
function placeCrenellations(point:{x:number;y:number}):void {
  const wall=wallAt(point);
  if(paused||gameOutcome!=="playing"||!wall||wall.crenellated||!spendStoredResource(simulation,"stone",5)){setStatus("Blanki wymagają własnego muru bez blanków i 5 kamienia.");return;}
  wall.crenellated=true;wall.maxHealth+=100;wall.health+=100;paintCrenellations(wall);
  const cost=placedStructures.get(wall.id);if(cost)cost.stone+=5;
  setResources();replaceSelection([wall]);setMode("select");setStatus("Mur wzmocniono blankami.");
}
function placeWatchtower(x: number, y: number): void {
  if (paused) { setStatus("Gra jest wstrzymana — budowanie jest niedostępne."); return; }
  if (wood < WATCHTOWER_COST.wood || stone < WATCHTOWER_COST.stone) {
    setStatus("Brakuje surowców: wieża wymaga 70 drewna i 30 kamienia.");
    return;
  }
  if (x < 40 || y < 40 || x > WORLD_SIZE.width - 40 || y > WORLD_SIZE.height - 40) {
    setStatus("Nie można budować poza granicami mapy.");
    return;
  }
  const buildTile = worldToCell(world.grid, { x, y });
  const buildPoint = buildTile ? worldPositionForCell(world.grid, buildTile.col, buildTile.row) : null;
  const footprint = buildPoint ? resolveStructureFootprint("watchtower", buildPoint) : null;
  if (!buildPoint || !footprint || hasUnitInsideFootprint(footprint)) {
    setStatus("Teren lub obszar pod wieżę jest zajęty. Wybierz wolny fragment siatki.");
    return;
  }

  if (totalResource(simulation, "wood") < WATCHTOWER_COST.wood || totalResource(simulation, "stone") < WATCHTOWER_COST.stone) {
    setStatus("Surowce muszą znajdować się fizycznie w Składzie.");
    return;
  }
  spendStoredResource(simulation, "wood", WATCHTOWER_COST.wood);
  spendStoredResource(simulation, "stone", WATCHTOWER_COST.stone);
  towerCounter += 1;
  const tower = createWatchtower(world.layers.structures, footprint.center.x, footprint.center.y, towerCounter);
  if (!registerBuildingFootprint(tower, footprint)) {
    tower.group.destroy({ children: true });
    depositStoredResource(simulation, "stockpile", "wood", WATCHTOWER_COST.wood);
    depositStoredResource(simulation, "stockpile", "stone", WATCHTOWER_COST.stone);
    setResources();
    setStatus("Nie udało się zarezerwować pól pod wieżę; zwrócono surowce.");
    return;
  }
  entities.push(tower);
  placedStructures.set(tower.id, { ...WATCHTOWER_COST });
  undoStack.push(tower.id);
  setResources();
  replaceSelection([tower]);
  setMode("select");
  setStatus("Wieża strażnicza wzniesiona.");
}

function placeTownBuilding(itemId: string, x: number, y: number): void {
  if (paused) { setStatus("Gra jest wstrzymana — budowanie jest niedostępne."); return; }
  const types: Record<string, TownBuildingType> = {
    hovel: "hovel", chapel: "chapel", church: "church", cathedral: "cathedral", inn: "inn",
    "good-things": "good", "bad-things": "bad", "mercenary-post": "mercenary-camp"
  };
  const type = types[itemId];
  if (!type) { setStatus("Ta budowla nie jest jeszcze dostępna."); return; }
  const cost = TOWN_BUILD_COSTS[type];
  if (simulation.wood < cost.wood || simulation.gold < cost.gold) {
    setStatus("Brakuje surowców: " + (cost.wood ? cost.wood + " drewna " : "") + (cost.gold ? cost.gold + " złota" : "") + ".");
    return;
  }
  if (x < 40 || y < 40 || x > WORLD_SIZE.width - 40 || y > WORLD_SIZE.height - 40) {
    setStatus("Nie można budować poza granicami mapy.");
    return;
  }
  const tile = worldToCell(world.grid, { x, y });
  const probe = tile ? worldPositionForCell(world.grid, tile.col, tile.row) : null;
  const footprint = probe ? resolveStructureFootprint(itemId, probe) : null;
  if (!probe || !footprint || hasUnitInsideFootprint(footprint)) {
    setStatus("Teren lub obszar pod budynek jest zajęty. Wybierz wolny fragment siatki.");
    return;
  }
  const point = footprint.center;

  townBuildingCounter += 1;
  const building = createTownBuilding(world.layers.structures, type, townBuildingCounter, point.x, point.y);
  if (!registerBuildingFootprint(building, footprint)) {
    building.group.destroy({ children: true });
    setStatus("Nie udało się zarezerwować pól pod budynek.");
    return;
  }
  entities.push(building);
  if (cost.wood && !spendStoredResource(simulation, "wood", cost.wood)) {
    releaseBuildingFootprint(world.grid, building);
    building.group.destroy({ children: true });
    entities.splice(entities.indexOf(building), 1);
    setStatus("Drewno musi znajdować się fizycznie w Składzie.");
    return;
  }
  simulation.gold -= cost.gold;

  const record: PlacedStructureCost = { wood: cost.wood, stone: 0, gold: cost.gold };
  if (type === "hovel") {
    record.housing = 8;
    setHovelCapacity(simulation, 1);
  } else if (type === "chapel" || type === "church" || type === "cathedral") {
    record.worksiteId = building.id;
    addWorksite(simulation, {
      id: building.id, kind: "religion", requiredWorkers: 1, workerIds: [],
      x: building.x, y: building.y, buildingType: type
    });
  } else if (type === "inn") {
    record.worksiteId = building.id;
    addWorksite(simulation, { id: building.id, kind: "inn", requiredWorkers: 1, workerIds: [], x: building.x, y: building.y });
  } else if (type === "good" || type === "bad") {
    record.fearObjectId = building.id;
    simulation.fearObjects.push({ id: building.id, kind: type, x: building.x, y: building.y });
    simulation.fear = calculateFearFactor(simulation.fearObjects, simulation.population);
  }
  placedStructures.set(building.id, record);
  undoStack.push(building.id);
  syncPopulationCounters(simulation);
  updateVillagerVisuals(0);
  setResources();
  replaceSelection([building]);
  setMode("select");
  renderMinimap();
  const placementNote = type === "hovel"
    ? "Pojemność mieszkalna +8."
    : type === "good" || type === "bad"
      ? "Współczynnik strachu: " + simulation.fear + "."
      : type === "inn"
        ? "Karczmarz obsadza gospodę. Dostawy piwa ze Składu zostaną uruchomione w etapie 4."
        : type === "mercenary-camp"
          ? "Obóz jest gotowy do wynajmowania pojedynczych żołnierzy za złoto."
          : "Miejsce pracy dla kapłana utworzone.";
  setStatus(building.name + " wzniesiono. " + placementNote);
}

function removePlacedStructure(entity: GameEntity, refundRatio: number): boolean {
  const cost = placedStructures.get(entity.id);
  if (!cost) return false;
  if(entity.fortificationKind==="moat"&&entities.some(e=>(e.fortificationKind==="bridge"||e.fortificationKind==="drawbridge")&&e.gridCol===entity.gridCol&&e.gridRow===entity.gridRow)){setStatus("Najpierw usuń most.");return false;}
  const index = entities.findIndex((candidate) => candidate.id === entity.id);
  if (index < 0) return false;
  const storage = cost.storageId
    ? simulation.logistics.storages.find((candidate) => candidate.id === cost.storageId)
    : undefined;
  if (storage && (Object.values(storage.inventory).some((amount) => (amount ?? 0) > 0) ||
      simulation.villagers.some((villager) => villager.targetStorageId === storage.id && !!villager.cargo?.length))) {
    setStatus("Nie można zburzyć magazynu, który zawiera towary lub jest celem aktywnej dostawy.");
    return false;
  }
  if (cost.storageModuleId) {
    const parentStorage = simulation.logistics.storages.find((candidate) => candidate.id === cost.storageModuleId);
    const slots = cost.storageModuleSlots ?? STORAGE_MODULE_CAPACITY;
    if (!parentStorage || storageUsedSlots(parentStorage) > parentStorage.capacitySlots - slots) {
      setStatus("Nie można zdjąć modułu: towary zajmują jeszcze jego pola. Najpierw opróżnij magazyn.");
      return false;
    }
  }
  const worksite = cost.worksiteId ? simulation.worksites.find((site) => site.id === cost.worksiteId) : undefined;
  if (worksite && (worksite.pendingOutput || worksite.pendingOutputs?.length || simulation.villagers.some((villager) =>
    (villager.worksiteId === worksite.id || villager.returnWorksiteId === worksite.id) && !!villager.cargo?.length
  ))) {
    setStatus("Pracownik lub budynek ma niedostarczony towar. Poczekaj na zakończenie transportu.");
    return false;
  }
  if (worksite?.productionType === "quarry" && simulation.worksites.some((site) => site.oxTetherFor === worksite.id)) {
    setStatus("Najpierw usuń przypisane uwiązy wołów.");
    return false;
  }
  const refundWood = Math.floor(cost.wood * refundRatio);
  const refundStone = Math.floor(cost.stone * refundRatio);
  const refundTargets: { resource: ResourceId; amount: number; storageId: string }[] = [];
  for (const [resource, amount] of [["wood", refundWood], ["stone", refundStone]] as [ResourceId, number][]) {
    if (amount <= 0) continue;
    const destination = simulation.logistics.storages.find((candidate) =>
      candidate.type === RESOURCE_DEFINITIONS[resource].storage && candidate.id !== cost.storageId && canStoreResource(candidate, resource, amount)
    );
    if (!destination) {
      setStatus("Brak wolnego miejsca w magazynie na zwrot kosztów. Opróżnij lub rozbuduj magazyn.");
      return false;
    }
    refundTargets.push({ resource, amount, storageId: destination.id });
  }
  for (const refund of refundTargets) depositStoredResource(simulation, refund.storageId, refund.resource, refund.amount);
  releaseGarrisonOf(entity);
  if (entity.fortificationKind) {
    removeFortificationFromTile(world.grid, entity);
    if (entity.fortificationKind === "moat" || entity.fortificationKind === "moat-plan") invalidateTerrainVisuals();
  }
  else releaseBuildingFootprint(world.grid, entity);
  entities.splice(index, 1);
  selectedIds.delete(entity.id);
  entity.group.destroy({ children: true });
  simulation.gold += Math.floor(cost.gold * refundRatio);
  if (cost.housing) setHovelCapacity(simulation, -1);
  if (cost.worksiteId) removeWorksite(simulation, cost.worksiteId);
  if (cost.storageId) removeStorage(simulation.logistics, cost.storageId);
  if (cost.storageModuleId) {
    const parentStorage = simulation.logistics.storages.find((candidate) => candidate.id === cost.storageModuleId);
    if (parentStorage) {
      parentStorage.capacitySlots -= cost.storageModuleSlots ?? STORAGE_MODULE_CAPACITY;
      parentStorage.moduleCount = Math.max(0, parentStorage.moduleCount - 1);
    }
  }
  if (cost.fearObjectId) {
    simulation.fearObjects = simulation.fearObjects.filter((object) => object.id !== cost.fearObjectId);
    simulation.fear = calculateFearFactor(simulation.fearObjects, simulation.population);
  }
  placedStructures.delete(entity.id);
  const stackIndex = undoStack.lastIndexOf(entity.id);
  if (stackIndex >= 0) undoStack.splice(stackIndex, 1);
  syncPopulationCounters(simulation);
  syncResourceCounters(simulation);
  updateVillagerVisuals(0);
  setResources();
  updateSelection();
  renderMinimap();
  return true;
}

function undoLastBuild(): void {
  if(networkRuntime){setStatus("Cofanie budowy nie jest dostępne w meczu sieciowym.");return;}
  if (paused) { setStatus("Gra jest wstrzymana — cofanie budowy jest niedostępne."); return; }
  const id = undoStack[undoStack.length - 1];
  if (!id) { setStatus("Nie ma budowy do cofnięcia."); return; }
  const entity = entities.find((candidate) => candidate.id === id);
  if (!entity) {
    undoStack.pop();
    setStatus("Ostatnia budowla nie istnieje — nie można jej cofnąć.");
    return;
  }
  if (!removePlacedStructure(entity, 1)) return;
  setMode("select");
  setStatus("Cofnięto ostatnią budowę. Zwrócono 100% kosztów.");
}

function demolishAt(x: number, y: number): void {
  if(networkRuntime){const e=findEntityAt(x,y);if(e?.team==="player"&&e.kind==="building")void sendNetwork({type:"demolish",building:e.id});return;}
  if (paused) { setStatus("Gra jest wstrzymana — burzenie jest niedostępne."); return; }
  const entity = findEntityAt(x, y);
  if (!entity || entity.kind !== "building" || entity.team !== "player") {
    setStatus("Wskaż własną budowlę, aby ją zburzyć.");
    return;
  }
  if (!placedStructures.has(entity.id)) {
    setStatus("Koszt tej budowli nie jest zapisany w prototypie — nie zostanie usunięta bez znanej kwoty zwrotu.");
    return;
  }
  if (removePlacedStructure(entity, 0.5)) {
    setMode("select");
    setStatus("Zburzono " + entity.name + ". Zwrócono 50% kosztów surowcowych.");
  }
}

function handleLeftClick(clientX: number, clientY: number, additive: boolean, toggle: boolean): void {
  if (paused && mode !== "select") { setStatus("Gra jest wstrzymana — wznowienie odblokuje budowanie i rozkazy."); return; }
  const point = screenToWorld(clientX, clientY);
  const bounds = canvas.getBoundingClientRect();
  const entity = findEntityAt(point.x, point.y,{x:clientX-bounds.left,y:clientY-bounds.top});

  if (mode === "build") {
    if(networkRuntime){if(selectedBuildItemId&&supportedBuild(selectedBuildItemId))void sendNetwork({type:"build",building:networkBuildingId(selectedBuildItemId),x:point.x,y:point.y});return;}
    if (selectedBuildItemId === "watchtower") placeWatchtower(point.x, point.y);
    else if (selectedBuildItemId === "crenellations") placeCrenellations(point);
    else if (specialBuildingType(selectedBuildItemId ?? "")) placeSpecialBuilding(specialBuildingType(selectedBuildItemId ?? "")!, point);
    else if (FORTIFICATION_BUILDING_IDS.includes(selectedBuildItemId ?? "")) placeFortification(selectedBuildItemId ?? "", point.x, point.y);
    else if (STAGE4_BUILDING_IDS.includes(selectedBuildItemId ?? "")) placeStage4Building(selectedBuildItemId ?? "", point.x, point.y);
    else placeTownBuilding(selectedBuildItemId ?? "", point.x, point.y);
    return;
  }
  if (mode === "demolish") {
    demolishAt(point.x, point.y);
    return;
  }
  if (mode === "attack-move") {
    issueAttackMove(point.x, point.y);
    return;
  }

  const units = selectedUnits();
  if (units.length > 0) {
    if (paused) { setStatus("Gra jest wstrzymana — rozkazy są niedostępne."); return; }
    if (entity?.fortificationKind === "moat-plan") {
      issueMoatWork(units, entity, "dig");
      return;
    }
    if (entity?.fortificationKind === "moat") {
      issueMoatWork(units, entity, "fill");
      return;
    }
    if(!networkRuntime&&entity?.team==="player"&&entity.kind==="building"&&garrisonCapacity(entity)>0&&issueGarrison(units,entity))return;
    if (entity?.team === "enemy") {
      issueAttackOrder(entity);
      return;
    }
    if (!entity) {
      issueFormationOrder(point.x, point.y, additive);
      return;
    }
    if (entity.kind === "unit" && entity.team === "player") {
      selectClickedEntity(entity, additive, toggle);
      return;
    }
    if (entity.kind === "building") {
      selectClickedEntity(entity, additive, toggle);
      return;
    }
  }

  if (entity) {
    selectClickedEntity(entity, additive, toggle);
  } else if (!additive && !toggle) {
    clearSelection();
    setStatus("Zaznaczenie wyczyszczone.");
  }
}

function updateSelectionRectangle(clientX: number, clientY: number): void {
  if (!pointerSession) return;
  const bounds = viewport.getBoundingClientRect();
  const left = Math.min(pointerSession.startX, clientX);
  const top = Math.min(pointerSession.startY, clientY);
  const right = Math.max(pointerSession.startX, clientX);
  const bottom = Math.max(pointerSession.startY, clientY);
  selectionRect.style.display = "block";
  selectionRect.style.left = `${left - bounds.left}px`;
  selectionRect.style.top = `${top - bounds.top}px`;
  selectionRect.style.width = `${right - left}px`;
  selectionRect.style.height = `${bottom - top}px`;
}

function hideSelectionRectangle(): void {
  selectionRect.style.display = "none";
}

canvas.addEventListener("pointerdown", (event: PointerEvent) => {
  if (event.button === 2) {
    pointerSession = {
      pointerId: event.pointerId, kind: "context",
      startX: event.clientX, startY: event.clientY,
      lastX: event.clientX, lastY: event.clientY,
      moved: false, additive: false, toggle: false
    };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (event.button !== 0 && event.button !== 1) return;
  const pan = event.button === 1 || (event.pointerType === "touch" && mobilePanMode);
  pointerSession = {
    pointerId: event.pointerId,
    kind: pan ? "pan" : "select",
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    moved: false,
    additive: event.shiftKey,
    toggle: event.ctrlKey || event.metaKey
  };
  canvas.setPointerCapture(event.pointerId);
  if (pan) canvas.style.cursor = "grabbing";
  event.preventDefault();
});

canvas.addEventListener("pointermove", (event: PointerEvent) => {
  edgePointer = { x: event.clientX, y: event.clientY };
  updateBuildPreview(event.clientX, event.clientY);
  if (!pointerSession || pointerSession.pointerId !== event.pointerId) return;
  const dx = event.clientX - pointerSession.lastX;
  const dy = event.clientY - pointerSession.lastY;
  const totalDistance = Math.hypot(event.clientX - pointerSession.startX, event.clientY - pointerSession.startY);

  if (pointerSession.kind === "context") {
    pointerSession.moved = totalDistance > 26;
    if (pointerSession.moved) {
      const bounds = viewport.getBoundingClientRect();
      gestureMenu.hidden = false;
      gestureMenu.style.left = (pointerSession.startX - bounds.left) + "px";
      gestureMenu.style.top = (pointerSession.startY - bounds.top) + "px";
    }
  } else if (pointerSession.kind === "pan") {
    worldRoot.position.x += dx;
    worldRoot.position.y += dy;
    pointerSession.moved = totalDistance > 2;
  } else if (mode === "select" && totalDistance > 5) {
    pointerSession.moved = true;
    updateSelectionRectangle(event.clientX, event.clientY);
  }
  pointerSession.lastX = event.clientX;
  pointerSession.lastY = event.clientY;
});
canvas.addEventListener("pointerleave", () => {
  edgePointer = null;
  if (!pointerSession) buildPreviewLayer.visible = false;
});

function finishPointer(event: PointerEvent): void {
  if (!pointerSession || pointerSession.pointerId !== event.pointerId) return;
  const session = pointerSession;
  pointerSession = null;
  hideSelectionRectangle();
  gestureMenu.hidden = true;

  if (session.kind === "context") {
    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    if (Math.hypot(dx, dy) > 26) {
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) zoomAt(zoom < 0.9 ? 1.15 : 0.62, session.startX, session.startY);
        else toggleHud();
      } else if (dy < 0) {
        toggleTacticalOverlay();
      } else {
        toggleFlatten();
      }
    } else if (mode !== "select") {
      setMode("select");
      setStatus("Anulowano aktywny tryb.");
    } else {
      clearSelection();
      setStatus("Zaznaczenie wyczyszczone.");
    }
    return;
  }
  if (session.kind === "pan") {
    canvas.style.cursor = mode === "select" ? "default" : mode === "attack-move" ? "crosshair" : mode === "build" ? "copy" : "not-allowed";
    return;
  }
  if (session.moved && mode === "select") {
    const bounds=canvas.getBoundingClientRect();
    selectBox({x:session.startX-bounds.left,y:session.startY-bounds.top},
      {x:event.clientX-bounds.left,y:event.clientY-bounds.top},session.additive,session.toggle);
  } else {
    handleLeftClick(event.clientX, event.clientY, session.additive, session.toggle);
  }
}
function cancelPointer(event: PointerEvent): void {
  if (!pointerSession || pointerSession.pointerId !== event.pointerId) return;
  const session = pointerSession;
  pointerSession = null;
  hideSelectionRectangle();
  gestureMenu.hidden = true;
  if (session.kind === "pan") {
    canvas.style.cursor = mode === "select" ? "default" : mode === "attack-move" ? "crosshair" : mode === "build" ? "copy" : "not-allowed";
  }
}
canvas.addEventListener("pointerup", finishPointer);
canvas.addEventListener("pointercancel", cancelPointer);
canvas.addEventListener("lostpointercapture", cancelPointer);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

function preserveCameraCenter(nextCenter: { x: number; y: number }): void {
  const worldAtCenter = viewportToWorld(lastViewportCenter, {
    position: { x: worldRoot.position.x, y: worldRoot.position.y },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,
  });
  const offset = worldToViewport(worldAtCenter, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,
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
  const focus = screenToWorld(
    clientX === undefined ? rect.left + px : clientX,
    clientY === undefined ? rect.top + py : clientY
  );
  const offset = worldToViewport(focus, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom: clamped,flat:flatProjection,
  });
  zoom = clamped;
  applyIsometricCameraTransform();
  worldRoot.position.set(px - offset.x, py - offset.y);
  zoomLabel.textContent = String(Math.round(zoom * 100)) + "%";
  minimapRenderer.renderCamera(currentMinimapCamera(), minimapViewportSize());
}

function centerCamera(): void {
  zoom = 1.0;
  worldRoot.pivot.set(MAP_PIVOT.x, MAP_PIVOT.y);
    applyIsometricCameraTransform();
  lastViewportCenter = { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
  if(networkState){const keep=networkState.entities.find(e=>e.side===networkState!.self&&e.type==="keep");if(keep)centerCameraOnPoint(keep);}else if(activeMap.id===1)centerCameraOnPoint(activeMap.start.keep);else worldRoot.position.set(lastViewportCenter.x, lastViewportCenter.y);
  zoomLabel.textContent = String(Math.round(zoom * 100)) + "%";
  minimapRenderer.renderCamera(currentMinimapCamera(), minimapViewportSize());
}

function centerCameraOnPoint(point: { x: number; y: number }): void {
  const offset = worldToViewport(point, {
    position: { x: 0, y: 0 },
    pivot: MAP_PIVOT,
    zoom,flat:flatProjection,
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
  if (panel === "selected") renderSelectionPanel();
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
  setStatus(hudVisible ? "HUD został pokazany." : "HUD został ukryty. Tab lub dotknięcie prawego górnego rogu przywraca interfejs.");
}
function resizeGameViewport():void {
  const width=viewport.clientWidth,height=viewport.clientHeight;
  if(!width||!height)return;
  if(width!==app.screen.width||height!==app.screen.height){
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
  dialogTitle.textContent = title;
  dialogKicker.textContent = kicker;
  dialogContent.innerHTML = html;
  dialogOverlay.hidden = false;
  document.querySelector<HTMLButtonElement>("#dialog-close")?.focus();
}

function closeDialog(): void {
  dialogOverlay.hidden = true;
}

function renderReports(): void {
  if(networkState){const p=networkState.players[networkState.self]!;openDialog("RAPORTY","GOSPODARKA MULTIPLAYER",'<div class="dialog-row"><span>Ludność</span><b>'+p.population+"/"+p.housing+'</b></div><div class="dialog-row"><span>Pracownicy</span><b>'+p.employed+'</b></div><div class="dialog-row"><span>Złoto</span><b>'+wholeStock(p.stock.gold)+'</b></div>');return;}
  const modifiers = getPopularityModifiers(simulation);
  const ration = simulation.food <= 0 ? 0 : simulation.ration;
  const monthlyFoodPerVillager: Record<number, number> = { 0: 0, 0.5: 0.1, 1: 0.2, 1.5: 0.32, 2: 0.4 };
  const requestedFood = simulation.population * monthlyFoodPerVillager[ration];
  const foodConsumed = Math.min(simulation.food, requestedFood);
  const foodShortage = requestedFood > simulation.food + 0.0001;
  const taxRule = TAX_RULES[simulation.tax];
  const bribe = simulation.tax.startsWith("bribe-");
  const bribeCost = bribe && simulation.bribeCostPerVillager !== null
    ? simulation.population * simulation.bribeCostPerVillager : 0;
  const bribePaid = bribe && simulation.bribeCostPerVillager !== null && simulation.gold >= bribeCost;
  const goldDelta = bribe ? (bribePaid ? -bribeCost : 0) : simulation.population * taxRule.goldPerVillager;
  const projected = Math.max(0, Math.min(100, simulation.popularity + modifiers.total));
  const army = entities.filter((entity) => entity.kind === "unit" && entity.team === "player");
  const armyByType = new Map<string, number>();
  for (const unit of army) {
    const type = unit.unitClass ?? unit.role;
    armyByType.set(type, (armyByType.get(type) ?? 0) + 1);
  }
  const armyRows = [...armyByType.entries()].map(([type, count]) =>
    '<div class="dialog-row"><span>' + type + '</span><b>' + count + '</b></div>'
  ).join("") || '<p class="dialog-note">Brak jednostek w armii.</p>';
  const storageRows = simulation.logistics.storages.map((storage) => {
    const contents = (Object.entries(storage.inventory) as [ResourceId, number][])
      .filter(([, amount]) => amount > 0)
      .map(([resource, amount]) => RESOURCE_DEFINITIONS[resource].name + " " + wholeStock(amount))
      .join(" · ") || "pusty";
    return '<div class="dialog-row"><span>' + storage.id + ' · ' + storage.type + '</span><b>' + storageUsedSlots(storage) + '/' + storage.capacitySlots + ' pól · ' + contents + '</b></div>';
  }).join("");
  const productionRows = simulation.worksites.filter((site) => site.productionType).map((site) => {
    const recipe = PRODUCTION_RECIPES[site.productionType!];
    const status = site.enabled === false ? "wstrzymano" : site.waitingReason ?? wholeProgress(((site.productionProgress ?? 0) / recipe.cycleSeconds) * 100) + "% cyklu";
    return '<div class="dialog-row"><span>' + recipe.name + ' · ' + site.workerIds.length + '/' + recipe.workers + ' prac.</span><b>' + status + '</b></div>';
  }).join("") || '<p class="dialog-note">Brak uruchomionych łańcuchów produkcji.</p>';
  const formatModifier = signedWhole;
  const rows = [
    ["Racje żywnościowe", modifiers.ration],
    ["Różnorodność żywności", modifiers.variety],
    [bribe ? "Łapówki" : "Podatki", modifiers.tax],
    ["Piwo · obsługa przez gospody", modifiers.beer],
    ["Religia · bonus stały", modifiers.religionPassive],
    ["Błogosławieństwa kapłanów", modifiers.blessings],
    ["Współczynnik strachu", modifiers.fear]
  ].map(([label, value]) => '<div class="dialog-row"><span>' + label + '</span><b>' + formatModifier(Number(value)) + '</b></div>').join("");
  const employed = simulation.villagers.filter((villager) => villager.status === "working" || villager.status === "walking-to-work").length;
  const priests = simulation.villagers.filter((villager) => villager.role === "priest" && villager.status !== "leaving").length;
  const activeSites = simulation.worksites.filter((site) => site.workerIds.length >= site.requiredWorkers).length;
  const goodCount = simulation.fearObjects.filter((object) => object.kind === "good").length;
  const badCount = simulation.fearObjects.filter((object) => object.kind === "bad").length;
  const rationNames: Record<number, string> = { 0: "Brak", 0.5: "Połowa", 1: "Normalne", 1.5: "Dodatkowe", 2: "Podwójne" };
  const historyRows = simulation.monthlyHistory.slice(-12).map((report) =>
    '<div class="dialog-row"><span>M' + (report.month - 1) + ' · ' + report.population + ' mieszk. · ' +
      report.unemployed + ' bezrob.</span><b>Popularność ' + signedWhole(report.popularityChange) + ' · Żywność −' + wholeNumber(report.foodConsumed) +
      ' · Podatki ' + signedWhole(report.taxes) +
      (report.bribeCost ? ' · Łapówka −' + wholeNumber(report.bribeCost) : '') + '</b></div>'
  ).join("");
  const historyMarkup = historyRows
    ? historyRows
    : '<p class="dialog-note">Brak rozliczonych miesięcy. Historia będzie wypełniać się po kolejnych 30 sekundach symulacji (z uwzględnieniem prędkości gry).</p>';
  openDialog("KSIĘGA RAPORTÓW", "BILANS BIEŻĄCY · PROGNOZA I OSTATNIE 12 MIESIĘCY",
    '<div class="dialog-grid">' +
      '<div class="dialog-stat"><small>OBECNA POPULARNOŚĆ</small><b>' + wholeNumber(simulation.popularity) + '/100</b></div>' +
      '<div class="dialog-stat"><small>PROGNOZA PO NASTĘPNYM TICKU</small><b>' + wholeNumber(projected) + '/100</b></div>' +
      '<div class="dialog-stat"><small>MIESZKAŃCY / MIEJSCA</small><b>' + simulation.population + '/' + simulation.housing + '</b></div>' +
      '<div class="dialog-stat"><small>BEZROBOTNI PRZY OGNISKU</small><b>' + simulation.unemployed + '/24</b></div>' +
      '<div class="dialog-stat"><small>PRACUJĄCY / MIEJSCA PRACY</small><b>' + employed + ' / ' + simulation.worksites.reduce((sum, site) => sum + site.requiredWorkers, 0) + '</b></div>' +
      '<div class="dialog-stat"><small>KAPŁANI / BŁOGOSŁAWIEŃSTWA</small><b>' + priests + ' / ' + Math.round(simulation.blessedShare * 100) + '%</b></div>' +
      '<div class="dialog-stat"><small>ŻYWNOŚĆ · RACJE ' + (rationNames[ration] ?? "brak") + '</small><b>' + wholeNumber(foodConsumed) + (foodShortage ? ' · NIEDOBÓR' : '') + '</b></div>' +
      '<div class="dialog-stat"><small>ZŁOTO · BILANS Z PODATKÓW</small><b>' + signedWhole(goldDelta) + '</b></div>' +
    '</div><h3>Składniki popularności</h3>' + rows +
    '<h3>Praca i strach</h3>' +
    '<div class="dialog-row"><span>Obsadzone miejsca pracy</span><b>' + activeSites + '/' + simulation.worksites.length + '</b></div>' +
    '<div class="dialog-row"><span>Dobre rzeczy / złe rzeczy</span><b>' + goodCount + ' / ' + badCount + '</b></div>' +
    '<div class="dialog-row"><span>Poziom strachu</span><b>' + formatModifier(simulation.fear) + '/5</b></div>' +
    '<div class="dialog-row"><span>Wydajność pracy</span><b>' + Math.round(getFearWorkMultiplier(simulation.fear) * 100) + '%</b></div>' +
    '<div class="dialog-row"><span>Mnożnik obrażeń własnego wojska</span><b>' + Math.round(getFearDamageMultiplier(simulation.fear) * 100) + '%</b></div>' +
    '<h3>Magazyny i towary · fizyczne pola</h3>' + storageRows +
    '<h3>Produkcja i logistyka</h3>' + productionRows +
    '<h3>Stan armii · według typów</h3>' + armyRows +
    '<h3>Historia · ostatnie 12 rozliczeń</h3>' + historyMarkup +
    '<p class="dialog-note">Towary zajmują ograniczone pola magazynów. Pracownicy przewożą je pieszo; produkcja czeka, gdy brakuje wejścia lub wolnego pola w magazynie docelowym. Przyrost ludności zatrzymuje się przy popularności poniżej 50, braku miejsca albo 24 bezrobotnych przy ognisku. Żołnierze nie zajmują miejsc mieszkalnych i nie zużywają racji. Koszt łapówek pozostaje nieaktywny, dopóki nie zostanie skonfigurowany.</p>');
}

function openRanking(): void {
  if(networkState){const p=networkState.players[networkState.self]!,o=networkState.players[1-networkState.self]!;openDialog("TABELA WYNIKÓW","MULTIPLAYER",'<div class="dialog-row"><span>Twoja armia</span><b>'+networkState.entities.filter(e=>e.side===p.side&&e.kind==="unit").length+'</b></div><div class="dialog-row"><span>Armia przeciwnika</span><b>'+networkState.entities.filter(e=>e.side===o.side&&e.kind==="unit").length+'</b></div>');return;}
  const ownArmy = entities.filter((entity) => entity.kind === "unit" && entity.team === "player").length;
  const enemyArmy = entities.filter((entity) => entity.kind === "unit" && entity.team === "enemy").length;
  const playerLord = entities.some((entity) => entity.lordSide === "player" && entity.health > 0);
  const enemyLord = entities.some((entity) => entity.lordSide === "enemy" && entity.health > 0);
  openDialog("TABELA WYNIKÓW", "ORDER OF MERIT · SIŁA WOJSK I WŁADCY",
    '<div class="dialog-row"><span>CASTELLUM · gracz</span><b>Złoto ' + wholeStock(simulation.gold) +
    ' · Armia ' + ownArmy + ' · Popularność ' + wholeNumber(simulation.popularity) + ' · Lord ' + (playerLord ? 'ŻYJE' : 'POLEGŁ') + '</b></div>' +
    '<div class="dialog-row"><span>WROGI LORD · NAJEŹDŹCY</span><b>Armia ' + enemyArmy + ' · Lord ' + (enemyLord ? 'ŻYJE' : 'POLEGŁ') + '</b></div>' +
    '<p class="dialog-note">Zestawienie pokazuje bieżący stan sił i władców. Przeciwnik nie posiada jeszcze własnego skarbca, populacji ani gospodarki, więc tych wskaźników nie symulujemy.</p>');
}

function openDiplomacy(): void {
  if(networkRuntime){openDialog("DYPLOMACJA","MULTIPLAYER",'<p>Tryb pojedynku PvP, bez sojuszników.</p>');return;}
  openDialog("DYPLOMACJA I SOJUSZNICY", "ROZKAZY DLA SPRZYMIERZONYCH LORDÓW",
    '<div class="empty-context"><span>♬</span><b>Brak sojuszników</b><p>W tej rozgrywce nie ma jeszcze sprzymierzonych Lordów AI. Rozkazy ataku, obrony i transfery zasobów zostaną aktywowane po wdrożeniu dyplomacji oraz ekonomii botów.</p></div>');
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
  simulation.ration = value as typeof simulation.ration;
  setStatus("Zmieniono poziom racji. Nowy bilans będzie rozliczony w kolejnym miesiącu.");
}

function openOptions(): void {
  if(networkRuntime){openDialog("OPCJE","MULTIPLAYER",'<div class="dialog-row"><span>Rozgrywka sieciowa</span><button data-dialog-action="menu">Opuść mecz</button></div><div class="dialog-row"><span>Widok mapy</span><button data-dialog-action="flatten">Zmień projekcję</button></div><div class="dialog-row"><span>Interfejs</span><button data-dialog-action="hud">Ukryj HUD</button></div>');return;}

  const taxValues: [string, string][] = [
    ["bribe-generous", "Hojna łapówka · +7"], ["bribe-large", "Duża łapówka · +5"],
    ["bribe-small", "Mała łapówka · +3"], ["none", "Brak podatków · +1"],
    ["low", "Niskie podatki · −2"], ["medium", "Średnie podatki · −4"],
    ["high", "Wysokie podatki · −6"], ["heavy", "Uciążliwe podatki · −8"],
    ["extortionate", "Złodziejskie podatki · −12"], ["cruel", "Okrutne podatki · −16"]
  ];
  const rationOptions = RATION_OPTIONS.map(([value, label]) =>
    '<option value="' + value + '"' + (simulation.ration === value ? " selected" : "") + '>' + label + '</option>'
  ).join("");
  const taxOptions = taxValues.map(([value, label]) =>
    '<option value="' + value + '"' + (simulation.tax === value ? " selected" : "") + '>' + label + '</option>'
  ).join("");
  openDialog("OPCJE", "USTAWIENIA ROZGRYWKI I STEROWANIA",
    '<div class="dialog-grid"><div class="dialog-stat"><small>PRĘDKOŚĆ GRY</small><b id="option-speed">' + wholeNumber(simulation.speed) + '</b>' +
    '<div class="dialog-actions"><button type="button" data-dialog-action="slower">−</button><button type="button" data-dialog-action="faster">＋</button></div></div>' +
    '<div class="dialog-stat"><small>WIDOK</small><b>' + (flattenLatched || temporaryFlatten ? "2D z góry" : "Izometryczny") +
    '</b><div class="dialog-actions"><button type="button" data-dialog-action="flatten">2D / izometria</button><button type="button" data-dialog-action="hud">Ukryj HUD</button></div><small>Powrót: Tab / prawy górny róg na ekranie dotykowym.</small></div></div>' +
    '<h3>Renderowanie Effulgence · GPU</h3><div class="effulgence-options">' +
    '<label class="dialog-stat"><small>GĘSTOŚĆ GLIFÓW</small><select data-effulgence-density>' +
    '<option value="small"' + (effulgenceSettings.density === "small" ? " selected" : "") + '>Czytelne · 10×16</option>' +
    '<option value="medium"' + (effulgenceSettings.density === "medium" ? " selected" : "") + '>Szczegółowe · 14×22 (zalecane)</option>' +
    '<option value="large"' + (effulgenceSettings.density === "large" ? " selected" : "") + '>Maksimum · 18×26</option></select></label>' +
    '<label class="dialog-stat"><small>POŚWIATA OGNIA · <output data-effulgence-value="bloom">' + wholeNumber(effulgenceSettings.bloomIntensity) + '%</output></small><input type="range" min="0" max="150" step="5" value="' + effulgenceSettings.bloomIntensity + '" data-effulgence-bloom></label>' +
    '<label class="dialog-stat"><small>JASNOŚĆ TERENU · <output data-effulgence-value="ambient">' + wholeNumber(effulgenceSettings.terrainAmbient) + '%</output></small><input type="range" min="50" max="150" step="5" value="' + effulgenceSettings.terrainAmbient + '" data-effulgence-ambient></label>' +
    '<label class="dialog-stat"><small>FAKTURA TERENU · <output data-effulgence-value="texture">' + wholeNumber(effulgenceSettings.terrainTexture) + '%</output></small><input type="range" min="0" max="100" step="5" value="' + effulgenceSettings.terrainTexture + '" data-effulgence-texture></label>' +
    '<label class="dialog-stat effulgence-toggle"><small>ANIMACJA WODY I DYMU</small><input type="checkbox" data-effulgence-shimmer' + (effulgenceSettings.shimmerEnabled ? ' checked' : '') + '> Włączone</label>' +
    '</div><p class="dialog-note">Każdy znak jest osobnym, pełnokolorowym glifem GPU. Kształt obiektu budują litery i symbole, a jego kontur podkreślają cień, materiał, kierunek światła i wysokość. Gęstość dotyczy maski pojedynczego glifu; kamera nie zamienia znaków na inne symbole. Jasność krajobrazu, poświata ognia i animacja wody oraz dymu są sterowane osobno.</p>' +
    '<h3>Gospodarka</h3><div class="dialog-grid">' +
    '<label class="dialog-stat"><small>RACJE ŻYWNOŚCIOWE</small><select data-option-ration>' + rationOptions + '</select></label>' +
    '<label class="dialog-stat"><small>PODATKI I ŁAPÓWKI</small><select data-option-tax>' + taxOptions + '</select></label>' +
    '</div><h3>Skróty</h3><div class="dialog-row"><span>LPM</span><b>Wybór / rozkaz / budowa</b></div>' +
    '<div class="dialog-row"><span>PPM klik</span><b>Anuluj / odznacz</b></div>' +
    '<div class="dialog-row"><span>PPM + gest</span><b>Obrót / spłaszczenie / zoom / HUD</b></div>' +
    '<div class="dialog-row"><span>Spacja · V</span><b>Spłaszczenie · przytrzymaj</b></div>' +
    '<div class="dialog-row"><span>X / C · Z</span><b>Obrót · zoom</b></div>' +
    '<div class="dialog-row"><span>P · + / −</span><b>Pauza · prędkość</b></div>' +
    '<div class="dialog-row"><span>Ctrl+Alt+0–9 / Alt+0–9</span><b>Zapis / skok do kamery</b></div>' +
    '<div class="dialog-row"><span>H G M B N I S</span><b>Skok do kluczowych budynków</b></div>' +
    '<h3>Stan rozgrywki</h3><div class="dialog-actions">' +
    '<button type="button" data-dialog-action="save">ZAPISZ GRĘ</button>' +
    '<button type="button" data-dialog-action="load">WCZYTAJ ZAPIS</button><button type="button" data-dialog-action="menu">MENU GŁÓWNE</button></div>' +
    '<p class="dialog-note">Zapis jest przechowywany lokalnie w tej przeglądarce. Koszt łapówek nie jest określony — ich premia nie zostanie przyznana bez konfiguracji kosztu.</p>');
}

function runDialogAction(action: string): void {
  if(networkRuntime){if(action==="menu"){if(networkState?.phase==="finished"||confirm("Opuścić mecz? Oznacza to poddanie."))void networkRuntime.exit();return;}if(action!=="flatten"&&action!=="hud")return;}
  if (action === "slower") setGameSpeed(simulation, simulation.speed - 5);
  else if (action === "faster") setGameSpeed(simulation, simulation.speed + 5);
  else if (action === "flatten") {toggleFlatten();closeDialog();return;}
  else if (action === "hud") { closeDialog(); toggleHud(); return; }
  else if (action === "save") { saveGame(); return; }
  else if (action === "load") { loadGame(); return; }
  else if(action==="menu"){if(window.confirm("Wrócić do menu? Niezapisane postępy zostaną utracone."))window.location.reload();return;}
  const speedLabel = document.querySelector<HTMLElement>("#option-speed");
  if (speedLabel) speedLabel.textContent = wholeNumber(simulation.speed);
}


const minimapRenderer = new MinimapRenderer(minimap, minimapGrid, minimapActors, minimapCamera);
function currentMinimapCamera() {
  return { position: { x: worldRoot.position.x, y: worldRoot.position.y }, pivot: MAP_PIVOT, zoom,flat:flatProjection };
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
  minimapRenderer.render(world.grid, entities.filter(e=>e.group.visible), simulation.villagers, selectedIds,
    currentMinimapCamera(), minimapViewportSize(), CAMPFIRE);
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

function saveControlGroup(number: number): void {
  const units = selectedUnits();
  if (units.length === 0) return;
  controlGroups.set(number, units.map((unit) => unit.id));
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

mobileDock.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const panButton = target.closest<HTMLButtonElement>("#mobile-pan-toggle");
  if (panButton) {
    mobilePanMode = !mobilePanMode;
    mobilePanToggle.setAttribute("aria-pressed", String(mobilePanMode));
    mobilePanToggle.classList.toggle("active", mobilePanMode);
    setStatus(mobilePanMode
      ? "Tryb przesuwania mapy: przeciągnij palcem po mapie. Dotknij ponownie PRZESUŃ, aby wrócić do zaznaczania."
      : "Tryb zaznaczania: dotknij obiekt lub przeciągnij, aby zaznaczyć obszar.");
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
buildingSection.addEventListener("change", () => {
  inspectedBuildingSection = buildingSection.value;
  renderSelectionPanel();
});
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
  if (matchMedia("(max-width:760px)").matches) setMobilePanel("build");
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
document.querySelector<HTMLButtonElement>("#book-button")?.addEventListener("click", renderReports);
document.querySelector<HTMLButtonElement>("#hud-reveal")?.addEventListener("click", toggleHud);
document.querySelector<HTMLButtonElement>("#zoom-in")?.addEventListener("click", () => zoomAt(zoom * 1.18));
document.querySelector<HTMLButtonElement>("#zoom-out")?.addEventListener("click", () => zoomAt(zoom / 1.18));
document.querySelector<HTMLButtonElement>("#reset-camera")?.addEventListener("click", centerCamera);
document.querySelector<HTMLButtonElement>("#dialog-close")?.addEventListener("click", closeDialog);
dialogOverlay.addEventListener("click", (event) => {
  if (event.target === dialogOverlay) closeDialog();
});
dialogContent.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-dialog-action]");
  if (button) runDialogAction(button.dataset.dialogAction ?? "");
});
dialogContent.addEventListener("input", (event) => {
  updateEffulgenceControl(event.target as HTMLElement);
});
dialogContent.addEventListener("change", (event) => {
  const control = event.target as HTMLSelectElement | HTMLInputElement;
  if (updateEffulgenceControl(control)) return;
  if (control.matches("[data-option-ration]")) {
    setRation(Number(control.value));
  } else if (control.matches("[data-option-tax]")) {
    if (control.value in TAX_RULES) {
      simulation.tax = control.value as typeof simulation.tax;
      setStatus("Zmieniono politykę podatkową. Bilans będzie rozliczony w kolejnym miesiącu.");
    }
  }
});


function togglePause(): void {
  if(networkRuntime){setStatus("Czas meczu kontroluje serwer.");return;}
  if (gameOutcome !== "playing") {
    setStatus("Rozgrywka została zakończona. Rozpocznij nową grę, aby kontynuować.");
    return;
  }
  paused = !paused;
  const button = document.querySelector<HTMLButtonElement>("#pause-button");
  if (button) {
    button.innerHTML = paused ? "<span>▶</span><small>WZNÓW</small>" : "<span>Ⅱ</span><small>PAUZA</small>";
    button.classList.toggle("paused", paused);
  }
  if (paused) setMode("select");
  updateSelection();
  setStatus(paused ? "Symulacja zatrzymana. Kamera i minimapa pozostają aktywne." : "Symulacja wznowiona.");
}
document.querySelector<HTMLButtonElement>("#pause-button")?.addEventListener("click", togglePause);

function updateSpeedLabel(): void {
  const label = document.querySelector<HTMLElement>("#speed-value");
  if (label) label.textContent = wholeNumber(simulation.speed);
  const optionSpeed = document.querySelector<HTMLElement>("#option-speed");
  if (optionSpeed) optionSpeed.textContent = wholeNumber(simulation.speed);
}
document.querySelector<HTMLButtonElement>("#speed-down")?.addEventListener("click", () => {
  setGameSpeed(simulation, simulation.speed - 5); updateSpeedLabel();
  setStatus(`Prędkość symulacji: ${wholeNumber(simulation.speed)}.`);
});
document.querySelector<HTMLButtonElement>("#speed-up")?.addEventListener("click", () => {
  setGameSpeed(simulation, simulation.speed + 5); updateSpeedLabel();
  setStatus(`Prędkość symulacji: ${wholeNumber(simulation.speed)}.`);
});


function captureCamera(): CameraState {
  return { x: worldRoot.position.x, y: worldRoot.position.y, zoom, rotation: 0,center:viewportToWorld({x:viewport.clientWidth/2,y:viewport.clientHeight/2},selectionCamera()) };
}

function restoreCamera(bookmark: CameraState): void {
  zoom = Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, bookmark.zoom));
  applyIsometricCameraTransform();
  const center=bookmark.center??viewportToWorld({x:viewport.clientWidth/2,y:viewport.clientHeight/2},{position:{x:bookmark.x,y:bookmark.y},pivot:MAP_PIVOT,zoom});
  centerCameraOnPoint(center);
  zoomLabel.textContent = Math.round(zoom * 100) + "%";
  renderMinimap();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCameraState(value: unknown): value is CameraState {
  return isRecord(value) &&
    typeof value.x === "number" && Number.isFinite(value.x) &&
    typeof value.y === "number" && Number.isFinite(value.y) &&
    typeof value.zoom === "number" && Number.isFinite(value.zoom) && value.zoom >= MIN_CAMERA_ZOOM && value.zoom <= 2 &&
    typeof value.rotation === "number" && Number.isInteger(value.rotation) && value.rotation >= 0 && value.rotation <= 3 &&
    (value.center===undefined||(isRecord(value.center)&&typeof value.center.x==="number"&&Number.isFinite(value.center.x)&&typeof value.center.y==="number"&&Number.isFinite(value.center.y)));
}

function safeSavedPoint(value: unknown): { x: number; y: number } | undefined {
  if (!isRecord(value) || typeof value.x !== "number" || typeof value.y !== "number" ||
      !Number.isFinite(value.x) || !Number.isFinite(value.y)) return undefined;
  if (value.x < 0 || value.y < 0 || value.x > WORLD_SIZE.width || value.y > WORLD_SIZE.height) return undefined;
  return { x: value.x, y: value.y };
}

function saveGame(): void {
  if(networkRuntime){setStatus("Mecz sieciowy nie używa lokalnego zapisu.");return;}
  try {
    syncResourceCounters(simulation);
    const savedEntities: SavedEntity[] = entities.map((entity) => {
      const { group: _group, combatThinkCooldown: _think, combatRouteCooldown: _retry, combatRouteGoal: _goal, combatBlockedTargetId: _blockedTarget, combatBlockedCooldown: _blockedCooldown, movementRetry: _moveRetry, movementFailures: _moveFailures, ...saved } = entity;
      return saved;
    });
    const snapshot: GameSave = {
      version: 4,
      mapId: activeMap.id,
      savedAt: new Date().toISOString(),
      simulation: { ...simulation },
      entities: savedEntities,
      fires: serializeFireSystem(fireSystem),
      marketThresholds,
      botBaseInitialized: true,
      botEconomy: { ...botEconomy },
      selectedIds: [...selectedIds],
      controlGroups: [...controlGroups.entries()].map(([number, ids]) => [number, [...ids]]),
      placedStructures: [...placedStructures.entries()].map(([id, cost]) => [id, { ...cost }]),
      undoStack: [...undoStack],
      towerCounter,
      townBuildingCounter,
      stage4BuildingCounter,
      recruitedUnitCounter,
      fortificationCounter,
      gameOutcome,
      camera: captureCamera(),
      cameraBookmarks: [...cameraBookmarks.entries()].map(([number, bookmark]) => [number, { ...bookmark }]),
      lastCameraBeforeJump: lastCameraBeforeJump ? { ...lastCameraBeforeJump } : null,
      flattenLatched,
      hudVisible
    };
    localStorage.setItem(mapSaveKey(activeMap.id), JSON.stringify(snapshot));
    closeDialog();
    setStatus("Zapisano rozgrywkę lokalnie w tej przeglądarce.");
  } catch (error) {
    closeDialog();
    setStatus("Nie udało się zapisać gry. Przeglądarka może blokować lokalne zapisy.");
    console.error("DOMINIUM save failed", error);
  }
}

function loadGame(): void {
  if(networkRuntime){setStatus("Mecz sieciowy nie używa lokalnego zapisu.");return;}
  let parsed: unknown;
  try {
    const raw = localStorage.getItem(mapSaveKey(activeMap.id));
    if (!raw) {
      closeDialog();
      setStatus(activeMap.id===1&&localStorage.getItem("dominium.save.map1.v1")
        ? "Stary zapis mapy 01 jest zachowany. Poprawiona mapa ma własny zapis ze względu na zmiany terenu."
        : "Nie znaleziono zapisu tej rozgrywki w tej przeglądarce.");
      return;
    }
    parsed = JSON.parse(raw);
  } catch (error) {
    closeDialog(); setStatus("Zapis jest uszkodzony lub niedostępny.");
    console.error("DOMINIUM save read failed", error);
    return;
  }

  if (!isRecord(parsed) || (parsed.mapId ?? 0) !== activeMap.id || (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3 && parsed.version !== 4) || !isRecord(parsed.simulation) ||
      !Array.isArray(parsed.entities) || !isCameraState(parsed.camera) ||
      typeof parsed.flattenLatched !== "boolean" || typeof parsed.hudVisible !== "boolean") {
    closeDialog(); setStatus("Nieprawidłowy lub nieobsługiwany format zapisu.");
    return;
  }

  const savedSimulation = parsed.simulation;
  const defaultSimulation = createSimulation();
  const defaults = defaultSimulation as unknown as Record<string, unknown>;
  for (const field of [
    "month", "speed", "monthProgress", "gold", "food", "wood", "stone", "popularity",
    "population", "housing", "unemployed", "ration", "tax", "bribeCostPerVillager", "foodTypes",
    "taverns", "beerBarrels", "churches", "cathedrals", "blessedShare", "fear",
    "spawnProgress", "elapsedSeconds", "nextVillagerId", "monthlyHistory"
  ]) {
    if (savedSimulation[field] === undefined) savedSimulation[field] = defaults[field];
  }
  const historyCandidate = Array.isArray(savedSimulation.monthlyHistory) ? savedSimulation.monthlyHistory.slice(-12) : [];
  savedSimulation.monthlyHistory = historyCandidate.filter((entry: unknown) =>
    isRecord(entry) && Number.isInteger(entry.month) && Number.isFinite(entry.foodConsumed) &&
    Number.isFinite(entry.taxes) && Number.isFinite(entry.bribeCost) &&
    Number.isFinite(entry.popularityChange) && Number.isFinite(entry.spawnedVillagers) &&
    Number.isFinite(entry.leftVillagers) && Number.isFinite(entry.unemployed) &&
    Number.isFinite(entry.population) && Array.isArray(entry.messages) &&
    isRecord(entry.modifiers) && Object.values(entry.modifiers).every((value) => typeof value === "number" && Number.isFinite(value))
  );
  const numericFields = [
    "month", "speed", "monthProgress", "gold", "food", "wood", "stone", "popularity",
    "population", "housing", "unemployed", "foodTypes", "taverns", "beerBarrels",
    "churches", "cathedrals", "blessedShare", "fear", "spawnProgress", "elapsedSeconds", "nextVillagerId"
  ];
  if (!numericFields.every((field) => typeof savedSimulation[field] === "number" && Number.isFinite(savedSimulation[field])) ||
      ![0, 0.5, 1, 1.5, 2].includes(Number(savedSimulation.ration)) ||
      typeof savedSimulation.tax !== "string" || !(savedSimulation.tax in TAX_RULES) ||
      (savedSimulation.bribeCostPerVillager !== null &&
        (typeof savedSimulation.bribeCostPerVillager !== "number" || !Number.isFinite(savedSimulation.bribeCostPerVillager)))) {
    closeDialog(); setStatus("Zapis zawiera nieprawidłowe dane gospodarki.");
    return;
  }
  if (Number(savedSimulation.speed) < 20 || Number(savedSimulation.speed) > 90 ||
      Number(savedSimulation.popularity) < 0 || Number(savedSimulation.popularity) > 100 ||
      Number(savedSimulation.month) < 1 || Number(savedSimulation.monthProgress) < 0 ||
      Number(savedSimulation.monthProgress) >= 30) {
    closeDialog(); setStatus("Zapis zawiera wartości poza dozwolonym zakresem.");
    return;
  }

  const legacyCivilianSave = !Array.isArray(savedSimulation.villagers);
  const legacyLogistics = createSimulation().logistics;
  if (!savedSimulation.logistics || typeof savedSimulation.logistics !== "object") {
    const stockpile = legacyLogistics.storages.find((storage) => storage.id === "stockpile")!;
    const granary = legacyLogistics.storages.find((storage) => storage.id === "storehouse")!;
    stockpile.inventory = {};
    granary.inventory = {};
    if (Number(savedSimulation.wood) > 0) stockpile.inventory.wood = Number(savedSimulation.wood);
    if (Number(savedSimulation.stone) > 0) stockpile.inventory.stone = Number(savedSimulation.stone);
    if (Number(savedSimulation.beerBarrels) > 0) stockpile.inventory.beer = Number(savedSimulation.beerBarrels);
    if (Number(savedSimulation.food) > 0) granary.inventory.apples = Number(savedSimulation.food);
  }
  let restoredLogistics;
  try {
    restoredLogistics = normalizeLogistics(savedSimulation.logistics, legacyLogistics);
  } catch {
    closeDialog(); setStatus("Zapis zawiera magazyn z przekroczoną pojemnością lub nieprawidłowym towarem.");
    return;
  }

  const allowedBaseIds = new Set(["keep", "barracks", "mill", "storehouse", "stockpile", "guard", "archers", "riders", "raiders", "lord", "enemy-lord"]);
  const savedRecords = parsed.entities.filter((entry): entry is Record<string, unknown> =>
    isRecord(entry) && typeof entry.id === "string" &&
    (allowedBaseIds.has(entry.id) || /^(guard|archers|riders|raiders)-u\d+$/.test(entry.id) ||
      /^bot-(raiders|slaves)-\d+(?:-u\d+)?$/.test(entry.id) ||
      /^recruit-(archers|crossbowmen|spearmen|pikemen|macemen|swordsmen|knights|black-monks|engineers|laddermen|miners|dogs)-\d+(?:-u\d+)?$/.test(entry.id) ||
      /^mercenary-(arab-archers|slaves|assassins|horse-archers|slingers|arab-swordsmen|fire-throwers)-\d+(?:-u\d+)?$/.test(entry.id) ||
      /^(wall-high|wall-low|gate-small|gate-large|moat-plan|moat|bridge|drawbridge)-\d+$/.test(entry.id) || (/^special-.+-\d+$/.test(entry.id) && !!specialBuildingType(entry.id)) || /^bot-watchtower-\d+$/.test(entry.id) || /^watchtower-\d+$/.test(entry.id) || /^hovel-\d+$/.test(entry.id) ||
      /^(chapel|church|cathedral|inn|mercenary-camp)-\d+$/.test(entry.id) || /^fear-(good|bad)-\d+$/.test(entry.id) ||
      /^(stockpile|granary|armory)-\d+$/.test(entry.id) || /^(stockpile|granary|armory)-module-\d+$/.test(entry.id) ||
      /^(woodcutter|quarry|iron-mine|pitch-worker|apple-orchard|hunter|dairy-farm|wheat-farm|hop-farm|mill|bakery|brewery|bowyer|poleturner|blacksmith|tanner|armourer|ox-tether|market)-\d+$/.test(entry.id)) &&
    typeof entry.x === "number" && Number.isFinite(entry.x) &&
    typeof entry.y === "number" && Number.isFinite(entry.y) &&
    typeof entry.health === "number" && Number.isFinite(entry.health)
  );

  savedRecords.splice(0, savedRecords.length, ...expandLegacyUnitRecords(savedRecords));
  if (!savedRecords.some((entry) => entry.id === "stockpile")) {
    savedRecords.push({ id: "stockpile", ...activeMap.start.stockpile, health: 100 });
  }
  // Version-1 saves from before the Lord system are upgraded in place.
  if (parsed.gameOutcome === undefined) {
    if (!savedRecords.some((entry) => entry.id === "lord")) savedRecords.push({ id: "lord", ...activeMap.start.lord, health: 100 });
    if (!savedRecords.some((entry) => entry.id === "enemy-lord")) savedRecords.push({ id: "enemy-lord", ...activeMap.start.enemyLord, health: 100 });
  }
  if (savedRecords.length === 0 || savedRecords.length > 1000) {
    closeDialog(); setStatus("Zapis nie zawiera prawidłowych obiektów rozgrywki.");
    return;
  }

  if (Array.isArray(savedSimulation.villagers)) {
    if (savedSimulation.villagers.length > 200 || !savedSimulation.villagers.every((entry) =>
      isRecord(entry) && typeof entry.id === "string" && typeof entry.x === "number" && Number.isFinite(entry.x) &&
      typeof entry.y === "number" && Number.isFinite(entry.y) &&
      ["idle", "walking-to-work", "working", "returning-to-campfire", "leaving", "fetching-input", "hauling-output", "returning-to-work", "waiting-at-storage", "waiting-for-route"].includes(String(entry.status)) &&
      ["laborer", "priest"].includes(String(entry.role)) && typeof entry.blessedUntil === "number" &&
      Array.isArray(entry.movementQueue) &&
      (entry.cargo === undefined || (Array.isArray(entry.cargo) && entry.cargo.every((item) =>
        isRecord(item) && typeof item.resource === "string" && item.resource in RESOURCE_DEFINITIONS &&
        typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount >= 0))) &&
      (entry.targetStorageId === undefined || typeof entry.targetStorageId === "string") &&
      (entry.returnWorksiteId === undefined || typeof entry.returnWorksiteId === "string"))) {
      closeDialog(); setStatus("Zapis zawiera nieprawidłową listę mieszkańców."); return;
    }
  }
  if (Array.isArray(savedSimulation.worksites) && !savedSimulation.worksites.every((entry) =>
    isRecord(entry) && typeof entry.id === "string" && typeof entry.x === "number" && Number.isFinite(entry.x) &&
    typeof entry.y === "number" && Number.isFinite(entry.y) && Number.isFinite(entry.requiredWorkers) &&
    Array.isArray(entry.workerIds) && entry.workerIds.every((id) => typeof id === "string") &&
    (entry.enabled === undefined || typeof entry.enabled === "boolean") &&
    (entry.productionType === undefined || (typeof entry.productionType === "string" && entry.productionType in PRODUCTION_RECIPES)) &&
    (entry.outputVariant === undefined || (typeof entry.outputVariant === "string" && entry.outputVariant in RESOURCE_DEFINITIONS)) &&
    (entry.productionProgress === undefined || (typeof entry.productionProgress === "number" && Number.isFinite(entry.productionProgress) && entry.productionProgress >= 0)) &&
    (entry.inputBuffer === undefined || (isRecord(entry.inputBuffer) && Object.entries(entry.inputBuffer).every(([resource, amount]) => resource in RESOURCE_DEFINITIONS && typeof amount === "number" && Number.isFinite(amount) && amount >= 0))) &&
    (entry.pendingOutputs === undefined || (Array.isArray(entry.pendingOutputs) && entry.pendingOutputs.every((item) => isRecord(item) && typeof item.resource === "string" && item.resource in RESOURCE_DEFINITIONS && typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount >= 0))) &&
    (entry.oxTetherFor === undefined || typeof entry.oxTetherFor === "string"))) {
    closeDialog(); setStatus("Zapis zawiera nieprawidłowe miejsca pracy."); return;
  }
  if (Array.isArray(savedSimulation.fearObjects) && !savedSimulation.fearObjects.every((entry) =>
    isRecord(entry) && typeof entry.id === "string" && (entry.kind === "good" || entry.kind === "bad") &&
    typeof entry.x === "number" && typeof entry.y === "number")) {
    closeDialog(); setStatus("Zapis zawiera nieprawidłowe obiekty strachu."); return;
  }

  // The save has passed all validation; only now discard transient combat shots.
  clearCombatProjectiles();
  // Detach GPU batches before disposing the previous world containers.
  effulgence.setLayers(null);
  // Recreate the deterministic world, then apply the saved state to its entities.
  for (const glyph of villagerViews.values()) glyph.destroy();
  villagerViews.clear();
  world.surface.destroy();
  for (const child of worldRoot.removeChildren()) child.destroy({ children: true });
  fireVisuals.clear();
  const freshWorld = createWorld(worldRoot);
  buildPreviewLayer = new Container();
  buildPreviewLayer.zIndex = 1000;
  worldRoot.addChild(buildPreviewLayer);
  buildPreviewRing = null;
  buildPreviewGlyph = null;
  buildPreviewLayer.visible = false;
  lastBuildPreviewClient = null;
  world.layers = freshWorld.layers;
  effulgence.setLayers(world.layers, buildPreviewLayer);
  world.grid = freshWorld.grid;
  world.surface = freshWorld.surface;
  tacticalOverlayEnabled=false;
  tacticalOverlayGlyphs=[];
  world.surface.setAppearance(effulgenceSettings.terrainTexture,false);
  world.setFlattened = freshWorld.setFlattened;
  world.updateEntityVisualElevation = freshWorld.updateEntityVisualElevation;
  createCampfireVisuals();
  selectionOverlay.setSelection([]);
  selectedIds.clear();
  placedStructures.clear();
  undoStack.length = 0;
  controlGroups.clear();
  cameraBookmarks.clear();
  towerCounter = 0;
  townBuildingCounter = 0;
  stage4BuildingCounter = 0;
  specialBuildingCounter=0;
  recruitedUnitCounter = 0;
  botRaidCounter = 0;
  botLordState = createBotLordState(0);
  botEconomy = restoreBotLordEconomyState(parsed.botEconomy, Number(savedSimulation.elapsedSeconds) || 0);
  fortificationCounter = 0;

  const baseById = new Map(freshWorld.entities.map((entity) => [entity.id, entity]));
  const restoredEntities: GameEntity[] = [];
  for (const record of [...savedRecords].sort((a,b)=>Number(/^(bridge|drawbridge)-/.test(String(a.id)))-Number(/^(bridge|drawbridge)-/.test(String(b.id))))) {
    const id = String(record.id);
    let entity = baseById.get(id);
    const botRaiderMatch = id.match(/^bot-(raiders|slaves)-(\d+)(?:-u\d+)?$/);
    if (!entity && botRaiderMatch) {
      entity = createCombatUnit(
        freshWorld.layers.actors,
        id,
        botRaiderMatch[1]!,
        Number(record.x),
        Number(record.y),
        "enemy"
      );
      entity.stance = "aggressive";
      botRaidCounter = Math.max(botRaidCounter, Number(botRaiderMatch[2]));
    }
    const recruitedMatch = id.match(/^recruit-(archers|crossbowmen|spearmen|pikemen|macemen|swordsmen|knights|black-monks|engineers|laddermen|miners|dogs)-(\d+)(?:-u\d+)?$/) ??
      id.match(/^mercenary-(arab-archers|slaves|assassins|horse-archers|slingers|arab-swordsmen|fire-throwers)-(\d+)(?:-u\d+)?$/);
    if (!entity && recruitedMatch) {
      entity = createCombatUnit(
        freshWorld.layers.actors,
        id,
        recruitedMatch[1]!,
        Number(record.x),
        Number(record.y),
        "player"
      );
      recruitedUnitCounter = Math.max(recruitedUnitCounter, Number(recruitedMatch[2]));
    }
    const fortificationMatch = id.match(/^(wall-high|wall-low|gate-small|gate-large|moat-plan|moat|bridge|drawbridge)-(\d+)$/);
    if (!entity && fortificationMatch) {
      const legacyGrid = parsed.version < 3;
      const savedCell = legacyGrid ? worldToCell(freshWorld.grid, { x: Number(record.x), y: Number(record.y) }) : null;
      const col = !legacyGrid && typeof record.gridCol === "number" ? Math.trunc(record.gridCol) : savedCell?.col ?? worldToCell(freshWorld.grid, { x: Number(record.x), y: Number(record.y) })?.col;
      const row = !legacyGrid && typeof record.gridRow === "number" ? Math.trunc(record.gridRow) : savedCell?.row ?? worldToCell(freshWorld.grid, { x: Number(record.x), y: Number(record.y) })?.row;
      if (col !== undefined && row !== undefined) {
        const restoredFortificationKind: FortificationKind =
          fortificationMatch[1] === "moat-plan" && record.fortificationKind === "moat"
            ? "moat"
            : fortificationMatch[1] as FortificationKind;
        entity = createFortification(
          freshWorld.layers.structures, freshWorld.grid, id,
          restoredFortificationKind, col, row
        ) ?? undefined;
        if (entity && typeof record.gateOpen === "boolean" && (entity.fortificationKind === "gate-small" || entity.fortificationKind === "gate-large" || entity.fortificationKind === "drawbridge")) {
          setFortificationGate(freshWorld.grid, entity, record.gateOpen);
        }
        fortificationCounter = Math.max(fortificationCounter, Number(fortificationMatch[2]));
      }
    }
    const botTowerMatch = id.match(/^bot-watchtower-(\d+)$/);
    if (!entity && botTowerMatch) {
      const suffix = Number(botTowerMatch[1]);
      entity = createWatchtower(freshWorld.layers.structures, Number(record.x), Number(record.y), suffix, "enemy");
      botEconomy.towerCount = Math.max(botEconomy.towerCount, suffix);
    }
    if (!entity && id.startsWith("watchtower-")) {
      const suffix = Number(id.slice("watchtower-".length));
      entity = createWatchtower(freshWorld.layers.structures, Number(record.x), Number(record.y), suffix);
      towerCounter = Math.max(towerCounter, suffix);
    }
    if (!entity && (/^hovel-\d+$/.test(id) || /^(chapel|church|cathedral|inn|mercenary-camp)-\d+$/.test(id) || /^fear-(good|bad)-\d+$/.test(id))) {
      const match = id.match(/^(fear-(?:good|bad)|hovel|chapel|church|cathedral|inn|mercenary-camp)-(\d+)$/);
      if (match) {
        const prefix = match[1]!;
        const suffix = Number(match[2]);
        const type: TownBuildingType = prefix === "fear-good" ? "good" : prefix === "fear-bad" ? "bad" : prefix as TownBuildingType;
        entity = createTownBuilding(freshWorld.layers.structures, type, suffix, Number(record.x), Number(record.y));
        townBuildingCounter = Math.max(townBuildingCounter, suffix);
      }
    }
    const specialType = /^special-.+-\d+$/.test(id)?specialBuildingType(id):undefined;
    if(!entity&&specialType){const suffix=Number(id.split("-").at(-1));entity=createSpecialBuilding(freshWorld.layers.structures,specialType,suffix,Number(record.x),Number(record.y));specialBuildingCounter=Math.max(specialBuildingCounter,suffix);}
    if (!entity) {
      const moduleMatch = id.match(/^(stockpile|granary|armory)-module-(\d+)$/);
      const storageMatch = id.match(/^(stockpile|granary|armory)-(\d+)$/);
      const logisticsMatch = id.match(/^(woodcutter|quarry|iron-mine|pitch-worker|apple-orchard|hunter|dairy-farm|wheat-farm|hop-farm|mill|bakery|brewery|bowyer|poleturner|blacksmith|tanner|armourer|ox-tether|market)-(\d+)$/);
      if (moduleMatch) entity = createStorageBuilding(freshWorld.layers.structures, moduleMatch[1] as StorageType, Number(moduleMatch[2]), Number(record.x), Number(record.y), true);
      else if (storageMatch) entity = createStorageBuilding(freshWorld.layers.structures, storageMatch[1] as StorageType, Number(storageMatch[2]), Number(record.x), Number(record.y));
      else if (logisticsMatch) entity = createProductionBuilding(freshWorld.layers.structures, logisticsMatch[1] as LogisticsBuildingType, Number(logisticsMatch[2]), Number(record.x), Number(record.y));
      if (logisticsMatch || storageMatch || moduleMatch) {
        const suffix = Number((moduleMatch ?? storageMatch ?? logisticsMatch)?.[2] ?? 0);
        stage4BuildingCounter = Math.max(stage4BuildingCounter, suffix);
      }
    }
    if (!entity) continue;
    entity.x = Number(record.x);
    entity.y = Number(record.y);
    if (parsed.version >= 3 && typeof record.footprintCol === "number" && Number.isInteger(record.footprintCol)) entity.footprintCol = record.footprintCol;
    if (parsed.version >= 3 && typeof record.footprintRow === "number" && Number.isInteger(record.footprintRow)) entity.footprintRow = record.footprintRow;
    if (typeof record.footprintWidth === "number" && Number.isInteger(record.footprintWidth)) entity.footprintWidth = record.footprintWidth;
    if (typeof record.footprintHeight === "number" && Number.isInteger(record.footprintHeight)) entity.footprintHeight = record.footprintHeight;
    if (typeof record.maxHealth === "number" && Number.isFinite(record.maxHealth)) entity.maxHealth = Math.max(1, record.maxHealth);
    if(record.crenellated===true&&(entity.fortificationKind==="wall-high"||entity.fortificationKind==="wall-low")){entity.crenellated=true;paintCrenellations(entity);}
    if(typeof record.specialStock==="number"&&Number.isFinite(record.specialStock))entity.specialStock=Math.max(0,Math.min(specialSpec(entity.id)?.capacity??0,Math.floor(record.specialStock)));
    if(typeof record.specialProgress==="number"&&Number.isFinite(record.specialProgress))entity.specialProgress=Math.max(0,Math.min(30,record.specialProgress));
    if(typeof record.garrisonId==="string")entity.garrisonId=record.garrisonId;
    if(typeof record.garrisonTargetId==="string")entity.garrisonTargetId=record.garrisonTargetId;
    if (typeof record.workProgress === "number" && Number.isFinite(record.workProgress)) entity.workProgress = Math.max(0, Math.min(100, record.workProgress));
    if (typeof record.moatWorkTargetId === "string") entity.moatWorkTargetId = record.moatWorkTargetId;
    if (record.moatWorkMode === "dig" || record.moatWorkMode === "fill") entity.moatWorkMode = record.moatWorkMode;
    entity.health = Math.max(0, Math.min(entity.maxHealth, Number(record.health)));
    entity.group.position.set(entity.x, entity.y);
    world.updateEntityVisualElevation(entity);
    entity.group.zIndex = entity.x + entity.y + (entity.kind === "building" ? 12.5 : 0);
    if (entity.kind === "unit") {
      Object.assign(entity, unitCombatState(entity.unitClass, { health: entity.health, maxHealth: entity.maxHealth }));
    }
    if (typeof record.attackCooldown === "number" && Number.isFinite(record.attackCooldown)) entity.attackCooldown = Math.max(0, record.attackCooldown);
    if (typeof record.attackTargetId === "string") entity.attackTargetId = record.attackTargetId;
    entity.attackMoveTarget = safeSavedPoint(record.attackMoveTarget);
    entity.moveTarget = safeSavedPoint(record.moveTarget);
    entity.movementQueue = Array.isArray(record.movementQueue)
      ? record.movementQueue.map(safeSavedPoint).filter((point): point is { x: number; y: number } => point !== undefined)
      : [];
    entity.movementOrders = Array.isArray(record.movementOrders)
      ? record.movementOrders.map(safeSavedPoint).filter((point): point is {x:number;y:number} => point !== undefined).slice(0,200)
      : undefined;
    entity.holdPosition = record.holdPosition === true;
    entity.stance = record.stance === "stand-ground" || record.stance === "defensive" || record.stance === "aggressive"
      ? record.stance : undefined;
    entity.stanceReturnTarget = safeSavedPoint(record.stanceReturnTarget);
    entity.automaticAttack = typeof record.automaticAttack === "boolean" ? record.automaticAttack : !!(entity.attackTargetId && (entity.stanceReturnTarget || entity.holdPosition));
    if (entity.automaticAttack && entity.attackTargetId) entity.stanceReturnTarget ??= { x: entity.x, y: entity.y };
    if (record.lordSide === "player" || record.lordSide === "enemy") entity.lordSide = record.lordSide;
    if (entity.fortificationKind === "gate-small" || entity.fortificationKind === "gate-large" || entity.fortificationKind === "drawbridge") {
      if (typeof record.gateAutoClose === "boolean") entity.gateAutoClose = record.gateAutoClose;
      if (typeof record.gateOpen === "boolean") setFortificationGate(freshWorld.grid, entity, record.gateOpen);
    }
    restoredEntities.push(entity);
  }

  const restoredIds = new Set(restoredEntities.map((entity) => entity.id));
  for (const entity of freshWorld.entities) {
    if (restoredIds.has(entity.id)) continue;
    const isEnemyBase = entity.id === "enemy-keep" || entity.id === "enemy-stockpile" || entity.id === "enemy-barracks";
    if (parsed.botBaseInitialized !== true && isEnemyBase) {
      restoredEntities.push(entity);
      restoredIds.add(entity.id);
      continue;
    }
    entity.group.destroy({ children: true });
  }
  freshWorld.entities.splice(0, freshWorld.entities.length, ...restoredEntities);
  world.entities = freshWorld.entities;
  entities = world.entities;
  rebuildBuildingFootprints(freshWorld.grid, entities);
  for (const unit of entities) {
    if (unit.kind !== "unit") continue;
    if(unit.garrisonId&&!entities.some(e=>e.id===unit.garrisonId&&e.health>0&&garrisonCapacity(e)>0))unit.garrisonId=undefined;
    if(!unit.garrisonId)repairInvalidPosition(freshWorld.grid, unit);else{unit.holdPosition=true;unit.group.zIndex=unit.x+unit.y+40;}
    if (!unit.attackTargetId && !unit.attackMoveTarget && !unit.moatWorkTargetId && !unit.stanceReturnTarget && !unit.movementOrders?.length && unit.moveTarget) {
      // A legacy save contains waypoints rather than a persistent final order.
      unit.movementOrders = [unit.movementQueue?.at(-1) ?? unit.moveTarget];
    }
    if (unit.movementOrders?.length) installRoute(unit, []);
    freshWorld.updateEntityVisualElevation(unit);
  }
  for (const structure of entities) addRestoredBuildingFootprintOutline(structure, freshWorld.grid);
  fireSystem = createFireSystemState();
  restoreFireSystem(fireSystem, freshWorld.grid, parsed.fires);
  syncFireVisuals();

  Object.assign(simulation, savedSimulation);
  marketThresholds = normalizeMarketThresholds(parsed.marketThresholds);
  nextMarketTrade = simulation.elapsedSeconds + 5;
  botLordState = createBotLordState(simulation.elapsedSeconds);
  simulation.logistics = restoredLogistics;
  if (legacyCivilianSave) {
    const defaults = createSimulation();
    simulation.villagers = defaults.villagers;
    simulation.worksites = defaults.worksites;
    simulation.fearObjects = [];
    simulation.spawnProgress = 0;
    simulation.elapsedSeconds = 0;
    simulation.nextVillagerId = defaults.nextVillagerId;
    syncPopulationCounters(simulation);
  }
  if (!Array.isArray(simulation.worksites)) simulation.worksites = [];
  const legacyMill = simulation.worksites.find((site) => site.id === "mill");
  if (legacyMill && !legacyMill.productionType) {
    legacyMill.productionType = "mill";
    legacyMill.productionProgress = 0;
    legacyMill.inputBuffer = {};
  }
  if (!Array.isArray(simulation.fearObjects)) simulation.fearObjects = [];
  if (!Array.isArray(simulation.villagers)) simulation.villagers = createSimulation().villagers;
  if (legacyCivilianSave) assignAvailableWorkers(simulation);
  syncPopulationCounters(simulation);
  syncResourceCounters(simulation);
  towerCounter = Math.max(towerCounter, typeof parsed.towerCounter === "number" ? parsed.towerCounter : 0);
  townBuildingCounter = Math.max(townBuildingCounter, typeof parsed.townBuildingCounter === "number" ? parsed.townBuildingCounter : 0);
  stage4BuildingCounter = Math.max(stage4BuildingCounter, typeof parsed.stage4BuildingCounter === "number" ? parsed.stage4BuildingCounter : 0);
  recruitedUnitCounter = Math.max(recruitedUnitCounter, typeof parsed.recruitedUnitCounter === "number" && Number.isFinite(parsed.recruitedUnitCounter) ? parsed.recruitedUnitCounter : 0);
  fortificationCounter = Math.max(fortificationCounter, typeof parsed.fortificationCounter === "number" && Number.isFinite(parsed.fortificationCounter) ? parsed.fortificationCounter : 0);
  gameOutcome = parsed.gameOutcome === "victory" || parsed.gameOutcome === "defeat" || parsed.gameOutcome === "draw" ? parsed.gameOutcome : "playing";

  if (Array.isArray(parsed.placedStructures)) {
    for (const entry of parsed.placedStructures) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !restoredIds.has(entry[0]) || !isRecord(entry[1])) continue;
      const { wood: savedWood, stone: savedStone, gold: savedGold, housing: savedHousing, worksiteId, fearObjectId,
        storageId, storageModuleId, storageModuleSlots } = entry[1];
      if (typeof savedWood === "number" && Number.isFinite(savedWood) &&
          typeof savedStone === "number" && Number.isFinite(savedStone)) {
        placedStructures.set(entry[0], {
          wood: Math.max(0, savedWood), stone: Math.max(0, savedStone),
          gold: typeof savedGold === "number" && Number.isFinite(savedGold) ? Math.max(0, savedGold) : 0,
          ...(typeof savedHousing === "number" ? { housing: savedHousing } : {}),
          ...(typeof worksiteId === "string" ? { worksiteId } : {}),
          ...(typeof fearObjectId === "string" ? { fearObjectId } : {}),
          ...(typeof storageId === "string" ? { storageId } : {}),
          ...(typeof storageModuleId === "string" ? { storageModuleId } : {}),
          ...(typeof storageModuleSlots === "number" && Number.isFinite(storageModuleSlots) ? { storageModuleSlots } : {})
        });
      }
    }
  }
  if (Array.isArray(parsed.undoStack)) {
    for (const id of parsed.undoStack) if (typeof id === "string" && placedStructures.has(id)) undoStack.push(id);
  }
  if (Array.isArray(parsed.controlGroups)) {
    for (const entry of parsed.controlGroups) {
      if (!Array.isArray(entry) || typeof entry[0] !== "number" || !Number.isInteger(entry[0]) ||
          entry[0] < 0 || entry[0] > 9 || !Array.isArray(entry[1])) continue;
      const ids = entry[1].filter((id): id is string =>
        typeof id === "string" && restoredEntities.some((entity) => entity.id === id && entity.kind === "unit" && entity.team === "player")
      );
      if (ids.length) controlGroups.set(entry[0], ids);
    }
  }
  if (Array.isArray(parsed.selectedIds)) {
    for (const id of parsed.selectedIds) if (typeof id === "string" && restoredIds.has(id)) selectedIds.add(id);
  }
  if (Array.isArray(parsed.cameraBookmarks)) {
    for (const entry of parsed.cameraBookmarks) {
      if (Array.isArray(entry) && typeof entry[0] === "number" && Number.isInteger(entry[0]) &&
          entry[0] >= 0 && entry[0] <= 9 && isCameraState(entry[1])) cameraBookmarks.set(entry[0], entry[1]);
    }
  }
  lastCameraBeforeJump = isCameraState(parsed.lastCameraBeforeJump) ? parsed.lastCameraBeforeJump : null;
  flattenLatched = parsed.flattenLatched;
  temporaryFlatten = false;
  hudVisible = parsed.hudVisible;
  applyHudVisibility();
  paused = gameOutcome !== "playing";
  const pauseButton = document.querySelector<HTMLButtonElement>("#pause-button");
  if (pauseButton) {
    pauseButton.innerHTML = "<span>Ⅱ</span><small>PAUZA</small>";
    pauseButton.classList.remove("paused");
  }

  applyFlattenState();
  restoreCamera(parsed.camera);
  setMode("select");
  setResources();
  updateSpeedLabel();
  const monthLabel = document.querySelector<HTMLElement>("#month-value");
  const populationLabel = document.querySelector<HTMLElement>("#population-value");
  const popularityLabel = document.querySelector<HTMLElement>("#popularity-value");
  if (monthLabel) monthLabel.textContent = "M" + simulation.month;
  if (populationLabel) populationLabel.textContent = simulation.population + "/" + simulation.housing;
  if (popularityLabel) popularityLabel.textContent = wholeNumber(simulation.popularity);
  updateSelection();
  updateVillagerVisuals(0);
  renderMinimap(true);
  closeDialog();
  setStatus("Wczytano zapis z " + displaySaveDate(parsed.savedAt) + ".");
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
    candidate.id === id || (id === "mercenary-camp" && candidate.id.startsWith("mercenary-camp-"))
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

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "escape" && !dialogOverlay.hidden) {
    event.preventDefault();
    closeDialog();
    return;
  }
  if (key === "tab" && !event.repeat){event.preventDefault();toggleHud();return;}
  if (!dialogOverlay.hidden) return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
  const numberKey = /^[0-9]$/.test(event.key);

  if (event.ctrlKey && event.altKey && numberKey) {
    saveCameraBookmark(Number(event.key));
    event.preventDefault();
    return;
  }
  if (event.altKey && !event.ctrlKey && numberKey) {
    jumpCameraBookmark(Number(event.key));
    event.preventDefault();
    return;
  }
  if (event.ctrlKey && numberKey) {
    saveControlGroup(Number(event.key));
    event.preventDefault();
    return;
  }
  if (!event.ctrlKey && !event.altKey && !event.metaKey && numberKey) {
    selectControlGroup(Number(event.key));
    return;
  }

  if (key === " " && !event.repeat) toggleTacticalOverlay();
  if (key === "v" && !event.repeat) {
    temporaryFlatten = true;
    applyFlattenState();
  }
  keysDown.add(key);
  if (key === "p" && !event.repeat) togglePause();
  if (key === "z" && !event.repeat) zoomAt(zoom < 0.9 ? 1.15 : 0.62);
  if (!networkRuntime && (key === "+" || key === "=" || key === "add") && !event.repeat) {
    setGameSpeed(simulation, simulation.speed + 5);
    updateSpeedLabel();
    setStatus("Prędkość symulacji: " + wholeNumber(simulation.speed) + ".");
  }
  if (!networkRuntime && (key === "-" || key === "subtract") && !event.repeat) {
    setGameSpeed(simulation, simulation.speed - 5);
    updateSpeedLabel();
    setStatus("Prędkość symulacji: " + wholeNumber(simulation.speed) + ".");
  }
  if (["h", "g", "m", "b", "n", "i", "s"].includes(key) && !event.ctrlKey && !event.altKey && !event.metaKey) {
    jumpToBuilding(key);
  }
  if (key === "escape") {
    if (!dialogOverlay.hidden) closeDialog();
    else setMode("select");
  }

  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
});
window.addEventListener("keyup", (event) => {
  const key = event.key.toLowerCase();
  keysDown.delete(key);
  if (key === "v" && temporaryFlatten) {
    temporaryFlatten = false;
    applyFlattenState();
  }
});
window.addEventListener("blur", () => {
  keysDown.clear();
  if (temporaryFlatten) {
    temporaryFlatten = false;
    applyFlattenState();
  }
});
window.addEventListener("pointermove", (event) => {
  if (!viewport.contains(event.target as Node)) {
    edgePointer = null;
    return;
  }
  edgePointer = { x: event.clientX, y: event.clientY };
});
window.addEventListener("pointerup", (event) => {
  const rect = viewport.getBoundingClientRect();
  const insideMap = viewport.contains(event.target as Node) &&
    event.clientX >= rect.left && event.clientX <= rect.right &&
    event.clientY >= rect.top && event.clientY <= rect.bottom;
  edgePointer = insideMap && event.button === 0
    ? { x: event.clientX, y: event.clientY }
    : null;
});

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  zoomAt(zoom * (event.deltaY < 0 ? 1.1 : 0.91), event.clientX, event.clientY);
}, { passive: false });

function resetCombatTarget(unit: GameEntity): void {
  unit.attackTargetId = undefined;
  unit.automaticAttack = undefined;
  unit.combatThinkCooldown = 0;
  unit.combatRouteCooldown = 0;
  unit.combatRouteGoal = undefined;
}

let movementRoundRobin = 0;

function moveUnit(unit: GameEntity, deltaSeconds: number, crowd: MovementCrowd<GameEntity>, allowPlan: () => boolean): void {
  if (unit.health <= 0 || unit.garrisonId || (!unit.moveTarget && !unit.movementOrders?.length)) return;
  const before = { x: unit.x, y: unit.y };
  const budget = (unit.moveSpeed ?? 92) * deltaSeconds;
  if (unit.movementOrders?.length && !unit.attackTargetId && !unit.moatWorkTargetId) {
    tickMovementOrder(world.grid, unit, budget, deltaSeconds, allowPlan);
  } else {
    const destination = unit.movementQueue?.at(-1) ?? unit.moveTarget;
    const result = advanceUnitRoute(world.grid, unit, budget);
    if (result === "blocked") {
      installRoute(unit, []);
      if (unit.attackTargetId) unit.combatRouteGoal = undefined;
      else if (!unit.attackMoveTarget && !unit.stanceReturnTarget && destination) enqueueMovementOrder(unit, destination, false);
    }
    if (result === "arrived" && !unit.attackTargetId && unit.attackMoveTarget) unit.attackMoveTarget = undefined;
  }
  // Soft avoidance never blocks a narrow passage; stationary shooters do not drift.
  if (!unit.attackTargetId) crowd.separate(world.grid, unit, before);
  if (unit.x !== before.x || unit.y !== before.y) {
    unit.group.rotation = Math.atan2(unit.y-before.y, unit.x-before.x) * 0.08;
    world.updateEntityVisualElevation(unit);
    unit.group.zIndex = unit.x + unit.y;

  }
}

function setGridRoute(unit: GameEntity, destination: { x: number; y: number }): boolean {
  const route = planMovementRoute(world.grid, unit, destination);
  if (!route) return false;
  installRoute(unit, route);
  if (!route.length && unit.attackMoveTarget) unit.attackMoveTarget = undefined;
  return true;
}

function moatApproach(unit: GameEntity, target: GameEntity): { route: { x: number; y: number }[]; point: { x: number; y: number } } | null {
  if (target.gridCol === undefined || target.gridRow === undefined) return null;
  const candidates: { route: { x: number; y: number }[]; point: { x: number; y: number } }[] = [];
  for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const tile = tileAt(world.grid, target.gridCol + dc!, target.gridRow + dr!);
    if (!tile?.walkable) continue;
    const point = worldPositionForCell(world.grid, tile.col, tile.row);
    if (!point) continue;
    const route = planMovementRoute(world.grid, unit, point);
    if (route) candidates.push({ route, point });
  }
  candidates.sort((a, b) => a.route.length - b.route.length);
  return candidates[0] ?? null;
}

function assignMoatWork(unit: GameEntity, target: GameEntity, mode: "dig" | "fill"): boolean {
  if (unit.kind !== "unit" || !target.fortificationKind) return false;
  if(unit.garrisonId||unit.unitClass==="dogs")return false;
  if (mode === "dig") {
    if (target.fortificationKind !== "moat-plan" ||
        !canWorkMoat(unit.unitClass) || unit.team !== "player") return false;
  } else if (target.fortificationKind !== "moat" || unit.team === "neutral" ||
      !(canWorkMoat(unit.unitClass) || (unit.team === "enemy" && unit.unitClass === "raiders")) ||
      entities.some((entity) => (entity.fortificationKind === "bridge" || entity.fortificationKind === "drawbridge") &&
        entity.gridCol === target.gridCol && entity.gridRow === target.gridRow)) {
    return false;
  }
  const approach = moatApproach(unit, target);
  if (!approach) return false;
  clearMovementOrder(unit);
  unit.moatWorkTargetId = target.id;
  unit.moatWorkMode = mode;
  resetCombatTarget(unit);
  unit.attackMoveTarget = undefined;
  unit.stanceReturnTarget = undefined;
  unit.holdPosition = false;
  installRoute(unit, approach.route);
  return true;
}

function issueMoatWork(units: GameEntity[], target: GameEntity, mode: "dig" | "fill"): void {
  if (paused || gameOutcome !== "playing") {
    setStatus("Pracą przy fosie można sterować tylko podczas aktywnej rozgrywki.");
    return;
  }
  let assigned = 0;
  for (const unit of units) if (assignMoatWork(unit, target, mode)) assigned += 1;
  if (assigned) {
    target.workProgress ??= 0;
    setStatus(mode === "dig"
      ? "Jednostki kopią wyznaczoną fosę. Postęp: " + wholeProgress(target.workProgress) + "%."
      : "Jednostki zasypują fosę.");
  } else {
    setStatus(mode === "dig"
      ? "Do kopania fosy potrzebni są włócznicy, łucznicy, pikinierzy, pałkarze, inżynierowie lub niewolnicy oraz wolne sąsiednie pole."
      : "Brak wolnego pola roboczego obok fosy.");
  }
}

function finishMoatWork(targetId: string): void {
  for (const unit of entities) {
    if (unit.moatWorkTargetId !== targetId) continue;
    unit.moatWorkTargetId = undefined;
    unit.moatWorkMode = undefined;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
  }
}

function updateMoatWork(deltaSeconds: number): void {
  const working = new Map<string, { target: GameEntity; diggers: number; fillers: number }>();
  for (const unit of entities) {
    if (unit.kind !== "unit" || !unit.moatWorkTargetId || !unit.moatWorkMode) continue;
    const target = entities.find((entity) => entity.id === unit.moatWorkTargetId);
    const expectedKind = unit.moatWorkMode === "dig" ? "moat-plan" : "moat";
    if (!target || target.fortificationKind !== expectedKind || target.gridCol === undefined || target.gridRow === undefined) {
      unit.moatWorkTargetId = undefined;
      unit.moatWorkMode = undefined;
      continue;
    }
    const center = worldPositionForCell(world.grid, target.gridCol, target.gridRow);
    if (!center || Math.hypot(unit.x - center.x, unit.y - center.y) > 40) continue;
    unit.moveTarget = undefined;
    unit.movementQueue = [];
    const entry = working.get(target.id) ?? { target, diggers: 0, fillers: 0 };
    if (unit.moatWorkMode === "dig") entry.diggers += 1;
    else entry.fillers += 1;
    working.set(target.id, entry);
  }

  for (const { target, diggers, fillers } of working.values()) {
    const amount = (diggers - fillers) * 22 * deltaSeconds;
    target.workProgress = Math.max(0, Math.min(100, (target.workProgress ?? 0) + amount));
    if (target.fortificationKind === "moat-plan" && target.workProgress >= 100) {
      if (completeMoatPlan(world.grid, target)) {
        finishMoatWork(target.id);
        setStatus("Wykopano fosę. Pole blokuje ruch pieszy.");
        updateSelection();
        renderMinimap(true);
      }
    } else if (target.fortificationKind === "moat" && target.workProgress >= 100) {
      removeFortificationFromTile(world.grid, target);
      const filledTile = tileAt(world.grid, target.gridCol ?? -1, target.gridRow ?? -1);
      if (filledTile) {
        filledTile.terrain = target.underlyingTerrain ?? "sand";
        filledTile.walkable = true;
        filledTile.buildable = true;
      }
      const index = entities.indexOf(target);
      if (index >= 0) entities.splice(index, 1);
      selectedIds.delete(target.id);
      target.group.destroy({ children: true });
      placedStructures.delete(target.id);
      const undoIndex = undoStack.lastIndexOf(target.id);
      if (undoIndex >= 0) undoStack.splice(undoIndex, 1);
      finishMoatWork(target.id);
      setStatus("Zasypano fosę. Przejście przez teren jest ponownie otwarte.");
      updateSelection();
      renderMinimap(true);
    }
  }
}


function clearCombatProjectiles(): void {
  for (const projectile of combatProjectiles) projectile.glyph.destroy({ children: true });
  combatProjectiles.length = 0;
}

function launchRangedProjectile(unit: GameEntity, target: GameEntity, damage: number): void {
  const distance = Math.hypot(target.x - unit.x, target.y - unit.y);
  const crossbow = unit.unitClass === "crossbowmen";
  const incendiary = unit.unitClass === "fire-throwers" || (["archers","arab-archers","horse-archers"].includes(unit.unitClass??"")&&entities.some(e=>e.team===unit.team&&e.health>0&&specialBuildingType(e.id)==="braizer"&&withinRadius(e,unit,75)));
  const sling = unit.unitClass === "slingers";
  const glyph = addGlyph(world.layers.effects, {
    char: incendiary ? "✶" : sling ? "·" : crossbow ? "➶" : "➳",
    x: unit.x,
    y: unit.y,
    size: crossbow ? 19 : 16,
    color: incendiary ? "#ff8c43" : unit.team === "enemy" ? "#a63832" : crossbow ? "#d3b36c" : "#e0dfd0",
    alpha: 1,
    weight: "bold",
    material: "vfx",
    emissive: 0.35,
    emissiveColor: unit.team === "enemy" ? "#a63832" : "#d3b36c"
  });
  glyph.rotation = Math.atan2(target.y - unit.y, target.x - unit.x);
  combatProjectiles.push({
    targetId: target.id,
    incendiary,
    start: { x: unit.x, y: unit.y },
    elapsed: 0,
    duration: projectileDuration(distance, incendiary ? 350 : sling ? 460 : crossbow ? 520 : 680),
    damage,
    glyph
  });
}

function advanceCombatProjectiles(
  deltaSeconds: number,
  defeated: GameEntity[],
  entityById: ReadonlyMap<string, GameEntity>
): void {
  for (let index = combatProjectiles.length - 1; index >= 0; index -= 1) {
    const projectile = combatProjectiles[index]!;
    const target = entityById.get(projectile.targetId);
    if (target && target.health <= 0) projectile.targetId = "";
    if (!target || !projectile.targetId) {
      projectile.glyph.destroy({ children: true });
      combatProjectiles.splice(index, 1);
      continue;
    }
    const progress = advanceProjectile(projectile, deltaSeconds);
    const point = projectilePointAt(projectile.start, target, progress);
    projectile.glyph.position.set(point.x, point.y);
    projectile.glyph.rotation = Math.atan2(target.y - point.y, target.x - point.x);
    if (progress < 1) continue;
    const shelter=target.garrisonId?entityById.get(target.garrisonId):undefined;
    target.health -= projectile.damage*(shelter?.crenellated?0.4:shelter?0.65:1);
    if (projectile.incendiary && (target.kind === "unit" || canCatchFire(target))) {
      const tile = worldToCell(world.grid, target);
      if (tile) igniteFire(fireSystem, tile.col, tile.row, 45);
      if(specialBuildingType(target.id)==="tar-pit"){if(tile)igniteFire(fireSystem,tile.col,tile.row,95);target.health=0;}
    }
    if (target.health <= 0) defeated.push(target);
    projectile.glyph.destroy({ children: true });
    combatProjectiles.splice(index, 1);
  }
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

function garrisonCapacity(entity:GameEntity):number {
  if(entity.kind!=="building"||entity.health<=0)return 0;
  if(entity.fortificationKind==="wall-high"||entity.fortificationKind==="wall-low")return 1;
  if(entity.id.startsWith("watchtower-")||entity.id.startsWith("bot-watchtower-"))return 2;
  const type=specialBuildingType(entity.id);return type?.startsWith("tower")?(specialSpec(entity.id)?.capacity??0):0;
}
function leaveGarrison(unit:GameEntity):void {
  unit.garrisonTargetId=undefined;
  if(!unit.garrisonId)return;
  unit.garrisonId=undefined;unit.holdPosition=false;resetCombatTarget(unit);
  const reserved=new Set(entities.filter(e=>e!==unit&&e.kind==="unit"&&e.health>0&&!e.garrisonId).map(e=>{const t=worldToCell(world.grid,e);return t?t.col+":"+t.row:"";}));
  repairInvalidPosition(world.grid,unit,reserved);world.updateEntityVisualElevation(unit);unit.group.zIndex=unit.x+unit.y;
}
function releaseGarrisonOf(building:GameEntity):void {
  for(const unit of entities)if(unit.garrisonId===building.id||unit.garrisonTargetId===building.id)leaveGarrison(unit);
}
function issueGarrison(units:GameEntity[],building:GameEntity):boolean {
  const capacity=garrisonCapacity(building);
  let free=capacity-entities.filter(e=>e.garrisonId===building.id||e.garrisonTargetId===building.id).length;
  if(free<=0){setStatus("Załoga jest pełna.");return true;}
  const wall=!!building.fortificationKind;
  const stair=wall?entities.find(e=>specialBuildingType(e.id)==="stairs"&&e.team===building.team&&e.health>0&&distance(e,building)<=world.grid.tileWidth*1.1):undefined;
  const ladder=wall?entities.find(e=>e.unitClass==="laddermen"&&e.team===building.team&&e.health>0&&distance(e,building)<=world.grid.tileWidth*2):undefined;
  if(wall&&!stair&&!ladder){setStatus("Potrzebujesz schodów przy murze lub drabiniarza.");return true;}
  let assigned=0;
  for(const unit of units){
    if(free<=0)break;
    if(!canGarrisonClass(unit.unitClass)||unit.unitClass==="dogs"||unit.garrisonId===building.id||unit.garrisonTargetId===building.id)continue;
    leaveGarrison(unit);const dest=stair??building;
    const route=planMovementRoute(world.grid,unit,dest);if(!route)continue;
    clearMovementOrder(unit);resetCombatTarget(unit);unit.attackMoveTarget=undefined;unit.stanceReturnTarget=undefined;unit.moatWorkTargetId=undefined;unit.moatWorkMode=undefined;
    unit.garrisonTargetId=building.id;installRoute(unit,route);free--;assigned++;
  }
  setStatus(assigned?"Jednostki wchodzą na fortyfikację: "+assigned:"Brak dostępnej drogi lub odpowiednich jednostek.");
  return true;
}
function updateGarrisons():void {
  for(const unit of entities){
    if(!unit.garrisonTargetId||unit.moveTarget||unit.movementOrders?.length)continue;
    const building=entities.find(e=>e.id===unit.garrisonTargetId&&e.health>0);
    unit.garrisonTargetId=undefined;
    if(!building||distance(unit,building)>world.grid.tileWidth*(Math.max(building.footprintWidth??1,building.footprintHeight??1)/2+2))continue;
    const occupied=entities.filter(e=>e.garrisonId===building.id);
    if(occupied.length>=garrisonCapacity(building))continue;
    const slot=Array.from({length:garrisonCapacity(building)},(_,i)=>({x:building.x+(i%3-1)*8,y:building.y+(Math.floor(i/3)-1)*8})).find(p=>!occupied.some(o=>distance(o,p)<4));
    if(!slot)continue;
    unit.garrisonId=building.id;unit.x=slot.x;unit.y=slot.y;unit.stance="stand-ground";unit.holdPosition=true;
    world.updateEntityVisualElevation(unit);unit.group.zIndex=building.x+building.y+40;
  }
}
function specialPanel(entity:GameEntity):string {
  const type=specialBuildingType(entity.id), spec=specialSpec(entity.id);
  if(entity.team!=="player")return "";
  if(type==="stables")return '<div class="selection-meta">KONIE <b>'+Math.floor(entity.specialStock??0)+'/4</b> · następny co 30 s</div>';
  if(type==="dog-kennel")return '<div class="worksite-controls"><div class="selection-meta">PSY <b>'+Math.floor(entity.specialStock??0)+'/4</b></div><button data-special-action type="button" '+((entity.specialStock??0)>0?'':'disabled')+'>UWOLNIJ PSY</button></div>';
  if(type==="oil-cauldron")return '<div class="worksite-controls"><div class="selection-meta">SMOŁA <b>'+wholeStock(totalResource(simulation,"pitch"))+'</b></div><button data-special-action type="button">WYLEJ OLEJ</button></div>';
  if(type==="tar-pit")return '<div class="selection-meta">SMOŁA · wymaga łucznika przy koksowniku</div><button data-special-action type="button">PODPAL</button>';
  const cap=garrisonCapacity(entity);
  if(cap)return '<div class="selection-meta">ZAŁOGA <b>'+entities.filter(e=>e.garrisonId===entity.id).length+'/'+cap+'</b> · '+(entity.crenellated?'BLANKI':'OBRONA')+'</div><button type="button" data-special-action>WYPROWADŹ ZAŁOGĘ</button>';
  if(spec&&["apothecary","well","water-pot","braizer","wolf-pit","stairs"].includes(type??""))return '<div class="selection-meta">'+spec.name.toUpperCase()+' · '+(spec.range?'ZASIĘG '+Math.round(spec.range/world.grid.tileWidth)+' PÓL':'AKTYWNA')+'</div><p>'+spec.note+'</p>';
  return "";
}
function specialAction(entity:GameEntity):void {
  const type=specialBuildingType(entity.id);
  if(garrisonCapacity(entity)>0){releaseGarrisonOf(entity);renderSelectionPanel();return;}
  if(type==="tar-pit"){
    const archer=entities.find(e=>e.kind==="unit"&&e.team===entity.team&&e.health>0&&["archers","arab-archers","horse-archers"].includes(e.unitClass??"")&&canStrike(world.grid,e,entity)&&entities.some(b=>specialBuildingType(b.id)==="braizer"&&b.team===e.team&&b.health>0&&withinRadius(b,e,75))&&(e.attackCooldown??0)<=0);
    if(!archer){setStatus("Wymagany gotowy łucznik przy koksowniku w zasięgu dołu.");return;}
    launchRangedProjectile(archer,entity,0);archer.attackCooldown=unitAttackInterval(archer.unitClass);setStatus("Wystrzelono ognistą strzałę w dół ze smołą.");return;
  }
  const spec=specialSpec(entity.id);if(!spec)return;
  const enemies=entities.filter(e=>e.kind==="unit"&&e.team==="enemy"&&e.health>0&&withinRadius(e,entity,spec.range??0));
  if(!enemies.length){setStatus("Brak przeciwnika w zasięgu.");return;}
  if(type==="dog-kennel"&&(entity.specialStock??0)>0){
    const spawn=recruitmentSpawnPoint(entity.id);if(!spawn){setStatus("Brak wolnego miejsca przy klatce.");return;}
    const dog=createCombatUnit(world.layers.actors,"recruit-dogs-"+(++recruitedUnitCounter),"dogs",spawn.x,spawn.y,entity.team);
    dog.attackTargetId=enemies[0]!.id;dog.stance="aggressive";dog.specialProgress=20;
    entity.specialProgress=0;entity.specialStock!--;entities.push(dog);setStatus("Uwolniono psa bojowego.");
  }
  if(type==="oil-cauldron"){
    if((entity.attackCooldown??0)>0||!entities.some(e=>e.unitClass==="engineers"&&e.team===entity.team&&e.health>0&&withinRadius(e,entity,75))||!spendStoredResource(simulation,"pitch",1)){setStatus("Wymagany inżynier, smoła i gotowy kocioł.");return;}
    for(const enemy of enemies){enemy.health-=spec.damage??60;const tile=worldToCell(world.grid,enemy);if(tile)igniteFire(fireSystem,tile.col,tile.row,55);}
    entity.attackCooldown=spec.interval??4;setResources();
  }
  renderSelectionPanel();
}
function updateSpecialBuildings(delta:number,defeated:GameEntity[]):void {
  for(const building of entities){
    if(building.kind!=="building"||building.health<=0)continue;
    const type=specialBuildingType(building.id),spec=specialSpec(building.id);
    if(!type||!spec)continue;
    if(type==="stables"||type==="dog-kennel"){const next=horseStockAfter(building.specialStock??0,building.specialProgress??0,delta,spec.capacity??4,type==="stables"?30:20);building.specialStock=next.stock;building.specialProgress=next.progress;}
    if(type==="oil-cauldron")building.attackCooldown=Math.max(0,(building.attackCooldown??0)-delta);
    if(type==="wolf-pit"||type==="tar-pit"){
      const tile=worldToCell(world.grid,building);
      if(!tile)continue;
      if(type==="wolf-pit"){
        const enemy=entities.find(e=>e.kind==="unit"&&e.team!==building.team&&e.team!=="neutral"&&e.health>0&&worldToCell(world.grid,e)===tile);
        if(enemy){enemy.health-=spec.damage??90;building.health=0;if(enemy.health<=0)defeated.push(enemy);}
      }else if(fireSystem.cells.has(tile.col+","+tile.row)){igniteFire(fireSystem,tile.col,tile.row,90);building.health=0;}
      if(building.health<=0)defeated.push(building);
    }
    if(type==="well"||type==="water-pot"||type==="apothecary"){
      building.attackCooldown=Math.max(0,(building.attackCooldown??0)-delta);
      if(building.attackCooldown>0)continue;building.attackCooldown=spec.interval??1;
      if(type==="apothecary"){
        const patient=entities.find(e=>e.kind==="unit"&&e.team===building.team&&e.health>0&&e.health<e.maxHealth&&withinRadius(e,building,spec.range??150));
        if(patient)patient.health=Math.min(patient.maxHealth,patient.health+8);
      }else for(const fire of fireCells(fireSystem)){const p=worldPositionForCell(world.grid,fire.col,fire.row);if(p&&withinRadius(p,building,spec.range??150)){fire.intensity-=25;if(fire.intensity<=0)fireSystem.cells.delete(fire.col+","+fire.row);break;}}
    }
  }
  for(const e of entities){if(e.unitClass==="dogs"&&e.health>0){e.specialProgress=Math.max(0,(e.specialProgress??20)-delta);if(!e.specialProgress)e.health=0;}if(e.health<=0)defeated.push(e);}
}
function updateCombat(deltaSeconds: number): void {
  const defeated: GameEntity[] = [];
  const aliveEntities = entities.filter((entity) => entity.health > 0);
  const alivePlayerUnits = aliveEntities.filter((entity) => entity.kind === "unit" && entity.team === "player");
  const aliveEnemyUnits = aliveEntities.filter((entity) => entity.kind === "unit" && entity.team === "enemy");
  const combatIndex = new CombatSpatialIndex(aliveEntities);
  let concealedSelection = false;
  for(const entity of aliveEnemyUnits) {
    if(entity.unitClass!=="assassins")continue;
    const visible = combatIndex.visibleTo(world.grid, entity, "player");
    if(entity.group.visible!==visible) entity.group.visible=visible;
    if(!visible && selectedIds.delete(entity.id)) concealedSelection=true;
  }
  if(concealedSelection) updateSelection();
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  const moatTargets = entities.filter((entity) => entity.fortificationKind === "moat");
  // Keep an open gate passable until hostile units have cleared its tile.
  // Close it once an opposing unit enters the six-cell approach area.
  let gateClosed = false;
  for (const gate of entities) {
    if ((gate.fortificationKind !== "gate-small" && gate.fortificationKind !== "gate-large" && gate.fortificationKind !== "drawbridge") ||
        gate.gateOpen !== true || gate.gateAutoClose === false) continue;
    const gateTile = worldToCell(world.grid, gate);
    if (!gateTile) continue;
    const opposingUnits = gate.team === "player" ? aliveEnemyUnits : alivePlayerUnits;
    const hostileOnGate = [...alivePlayerUnits, ...aliveEnemyUnits].some((unit) => {
      const tile = worldToCell(world.grid, unit);
      return tile?.col === gateTile.col && tile?.row === gateTile.row;
    });
    if (hostileOnGate) continue;
    const hostileApproaching = opposingUnits.some((unit) => {
      const tile = worldToCell(world.grid, unit);
      return !!tile && Math.abs(tile.col - gateTile.col) <= 6 && Math.abs(tile.row - gateTile.row) <= 6;
    });
    if (hostileApproaching && setFortificationGate(world.grid, gate, false)) gateClosed = true;
  }
  if (gateClosed) {
    renderMinimap();
    if ([...selectedIds].some((id) => entities.find((entity) => entity.id === id)?.fortificationKind?.includes("gate"))) updateSelection();
  }
  // Avoid duplicate tower fire while an earlier projectile is already
  // certain to defeat the same target.
  const pendingProjectileDamage = new Map<string, number>();
  for (const projectile of combatProjectiles) {
    pendingProjectileDamage.set(projectile.targetId, (pendingProjectileDamage.get(projectile.targetId) ?? 0) + projectile.damage);
  }
  // Watchtowers automatically defend nearby friendly territory. Fortification
  // and terrain cells participate in the same path/line-of-sight grid.
  for (const tower of entities) {
    const towerSpec=specialSpec(tower.id);
    const isTower = tower.id.startsWith("watchtower-") || tower.id.startsWith("bot-watchtower-") || (specialBuildingType(tower.id)?.startsWith("tower")===true);
    if (!isTower || tower.health <= 0) continue;
    tower.attackCooldown = Math.max(0, (tower.attackCooldown ?? 0) - deltaSeconds);
    if (tower.attackCooldown > 0) continue;
    const enemyTeam = tower.team === "player" ? "enemy" : "player";
    const candidates = enemyTeam === "enemy" ? aliveEnemyUnits : alivePlayerUnits;
    let target: GameEntity | undefined;
    let bestDistanceSquared = (towerSpec?.range??280)**2;
    for (const candidate of candidates) {
      if (candidate.health <= (pendingProjectileDamage.get(candidate.id) ?? 0) || !combatIndex.visibleTo(world.grid,candidate,tower.team)) continue;
      const dx = candidate.x - tower.x;
      const dy = candidate.y - tower.y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= bestDistanceSquared) continue;
      // Elevated defenders shoot across ground obstacles.
      target = candidate;
      bestDistanceSquared = distanceSquared;
    }
    if (!target) { tower.attackCooldown = 0.2; continue; }
    const damage=towerSpec?.damage??12;
    launchRangedProjectile(tower, target, damage);
    pendingProjectileDamage.set(target.id, (pendingProjectileDamage.get(target.id) ?? 0) + damage);
    tower.attackCooldown = towerSpec?.interval??1.2;
  }

  advanceCombatProjectiles(deltaSeconds, defeated, entityById);
  updateSpecialBuildings(deltaSeconds,defeated);
  defeated.push(...advanceFireSystem(fireSystem, world.grid, entities, deltaSeconds));
  syncFireVisuals();

  const occupied = new Map<string, number>();
  const reserveApproach = (point: {x:number;y:number}): void => {
    const key = Math.floor(point.x/world.grid.tileWidth) + ":" + Math.floor(point.y/world.grid.tileHeight);
    occupied.set(key, (occupied.get(key) ?? 0) + 1);
  };
  for (const unit of aliveEntities) {
    if (unit.kind !== "unit") continue;
    reserveApproach(unit);
    if (unit.attackTargetId && unit.moveTarget) reserveApproach(unit.movementQueue?.at(-1) ?? unit.moveTarget);
  }
  let routeBudget = 8; // bound expensive replanning per simulation frame
  for (const unit of entities) {
    if (!canFight(unit) || unit.moatWorkTargetId || unit.garrisonTargetId) continue;
    unit.attackCooldown = Math.max(0, (unit.attackCooldown ?? 0) - deltaSeconds);
    unit.combatThinkCooldown = Math.max(0, (unit.combatThinkCooldown ?? 0) - deltaSeconds);
    unit.combatBlockedCooldown = Math.max(0,(unit.combatBlockedCooldown??0)-deltaSeconds);
    if (!unit.combatBlockedCooldown) unit.combatBlockedTargetId=undefined;
    unit.combatRouteCooldown = Math.max(0, (unit.combatRouteCooldown ?? 0) - deltaSeconds);
    const standGround = unit.stance === "stand-ground" || unit.holdPosition === true;
    const ranged = isRangedUnit(unit);
    // Enemy attack-move remains strategic; only its opportunistic fights are local.
    if (unit.team === "enemy" && unit.attackMoveTarget && !unit.attackTargetId && !unit.moveTarget) {
      unit.pathRetryCooldown = Math.max(0, (unit.pathRetryCooldown ?? 0) - deltaSeconds);
      if (unit.pathRetryCooldown === 0 && routeBudget > 0) {
        routeBudget--;
        unit.pathRetryCooldown = 1;
        if (!setGridRoute(unit, unit.attackMoveTarget)) {
          let nearestMoat: GameEntity | undefined;
          let bestDistance = Infinity;
          for (const moat of moatTargets) {
            const d = distance(unit, moat);
            if (d < bestDistance) { bestDistance = d; nearestMoat = moat; }
          }
          if (nearestMoat) assignMoatWork(unit, nearestMoat, "fill");
        }
      }
      if (unit.moatWorkTargetId) continue;
    }
    let target = unit.attackTargetId ? entityById.get(unit.attackTargetId) : undefined;
    const origin = unit.stanceReturnTarget ?? { x: unit.x, y: unit.y };
    if (unit.attackTargetId && (!target || !isHostile(unit, target) || !combatIndex.visibleTo(world.grid,target,unit.team) ||
        (unit.automaticAttack && !automaticTargetValid(world.grid, unit, target, origin)))) {
      resetCombatTarget(unit);
      unit.moveTarget = undefined;
      unit.movementQueue = [];
      target = undefined;
    }

    // Ordinary move and work orders are not interrupted by opportunistic combat.
    // Attack-move is explicitly allowed to pause and resume.
    const marching = !!unit.movementOrders?.length || (!!unit.moveTarget && (!unit.attackMoveTarget && !unit.stanceReturnTarget || canShootWhileMoving(unit.unitClass)));
    // Mounted archers fire opportunistically without cancelling a move order.
    if (!target && marching && canShootWhileMoving(unit.unitClass) && unit.attackCooldown === 0 && unit.combatThinkCooldown === 0) {
      unit.combatThinkCooldown = 0.25;
      const shot = combatIndex.nearest(world.grid, unit, {x:unit.x,y:unit.y});
      if (shot && canStrike(world.grid, unit, shot)) {
        const fear = unit.team === "player" ? getFearDamageMultiplier(simulation.fear) : 1;
        const uphill = (worldToCell(world.grid,unit)?.elevation ?? 0) < (worldToCell(world.grid,shot)?.elevation ?? 0) ? 0.5 : 1;
        launchRangedProjectile(unit, shot, (unit.attackDamage ?? 9) * fear * uphill *
          armorDamageMultiplier(unit.unitClass, shot.unitClass, true));
        unit.attackCooldown = unitAttackInterval(unit.unitClass);
      }
    }
    if (!target && !marching && unit.combatThinkCooldown === 0) {
      unit.combatThinkCooldown = 0.2 + (unit.id.length % 5) * 0.025;
      const next = combatIndex.nearest(world.grid, unit, origin, unit.combatBlockedTargetId);
      if (next) {
        unit.stanceReturnTarget ??= { x: unit.x, y: unit.y };
        unit.attackTargetId = next.id;
        unit.automaticAttack = true;
        unit.combatRouteCooldown = 0;
        unit.moveTarget = undefined;
        unit.movementQueue = [];
        target = next;
      }
    }
    if (!target) {
      if (unit.attackMoveTarget) {
        unit.stanceReturnTarget = undefined;
        if (!unit.moveTarget && unit.combatRouteCooldown === 0 && routeBudget > 0 && unit.team !== "enemy") {
          routeBudget--;
          unit.combatRouteCooldown = 0.6;
          setGridRoute(unit, unit.attackMoveTarget);
        }
      } else if (unit.stanceReturnTarget) {
        const home = unit.stanceReturnTarget;
        if (distance(home, unit) <= 4 || (worldToCell(world.grid,home)?.walkable === false && distance(home,unit)<=world.grid.tileWidth*1.5)) unit.stanceReturnTarget = undefined;
        else if (!unit.moveTarget && unit.combatRouteCooldown === 0 && routeBudget > 0) {
          routeBudget--;
          unit.combatRouteCooldown = 0.6;
          setGridRoute(unit, home);
        }
      }
      continue;
    }
    const inRange = canStrike(world.grid, unit, target);
    if (!inRange) {
      // Ranged auto-combat never issues movement, even in aggressive stance.
      // An explicit player attack order may approach firing range.
      if (unit.garrisonId || (unit.automaticAttack && (ranged || standGround))) {
        resetCombatTarget(unit);
        unit.moveTarget = undefined;
        unit.movementQueue = [];
        continue;
      }
      const goalMoved = !unit.combatRouteGoal || distance(unit.combatRouteGoal, target) >= world.grid.tileWidth;
      if (unit.combatRouteCooldown === 0 && (!unit.moveTarget || goalMoved) && routeBudget > 0) {
        routeBudget--;
        unit.combatRouteCooldown = 0.45 + (unit.id.length % 4) * 0.06;
        const route = approachRoute(world.grid, unit, target, unit.automaticAttack ? origin : undefined, occupied);
        unit.combatRouteGoal = { x: target.x, y: target.y };
        if (route?.length) {
          reserveApproach(route.at(-1)!);
          unit.moveTarget = route[0];
          unit.movementQueue = route.slice(1);
        } else if (unit.automaticAttack) {
          unit.combatBlockedTargetId=target.id; unit.combatBlockedCooldown=2;
          installRoute(unit, []);
          resetCombatTarget(unit);
          unit.combatThinkCooldown = 0.8;
          unit.combatRouteCooldown = 0.5;
        }
      }
      continue;
    }
    const unitTile = worldToCell(world.grid, unit);
    const targetTile = worldToCell(world.grid, target);
    const elevationDifference = (unitTile?.elevation ?? 0) - (targetTile?.elevation ?? 0);
    {
      unit.moveTarget = undefined;
      unit.movementQueue = [];
      unit.combatRouteGoal = undefined;
      if (unit.attackCooldown === 0) {
        const fearDamage = unit.team === "player" ? getFearDamageMultiplier(simulation.fear) : 1;
        const isRanged = ranged;
        const uphillPenalty = isRanged && elevationDifference < 0 ? 0.5 : 1;
        const armorMultiplier = armorDamageMultiplier(unit.unitClass, target.unitClass, isRanged);
        const damage = (unit.attackDamage ?? 9) * fearDamage * uphillPenalty * armorMultiplier * (unit.unitClass==="miners"&&target.kind==="building"&&(target.fortificationKind||garrisonCapacity(target)>0)?8:1);
        if (isRanged) {
          launchRangedProjectile(unit, target, damage);
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
        } else {
          target.health -= damage;
          if (unit.unitClass === "slaves" && canCatchFire(target)) {
            const targetTile = worldToCell(world.grid, target);
            if (targetTile) igniteFire(fireSystem, targetTile.col, targetTile.row, 30);
          }
          unit.attackCooldown = unitAttackInterval(unit.unitClass);
          if (target.health <= 0) defeated.push(target);
        }
      }
    }
  }

  for (const entity of new Set(defeated)) {
    releaseGarrisonOf(entity);
    if (entity.fortificationKind) {
      removeFortificationFromTile(world.grid, entity);
      if (entity.fortificationKind === "moat" || entity.fortificationKind === "moat-plan") invalidateTerrainVisuals();
    } else releaseBuildingFootprint(world.grid, entity);
    const index = entities.findIndex((candidate) => candidate.id === entity.id);
    if (index >= 0) entities.splice(index, 1);
    selectedIds.delete(entity.id);
    entity.group.destroy({ children: true });
    setStatus(entity.name + " został zniszczony.");
  }
  if (defeated.length > 0) updateSelection();

  const nextOutcome = resolveLordOutcome(
    entities.some((candidate) => candidate.lordSide === "player" && candidate.health > 0),
    entities.some((candidate) => candidate.lordSide === "enemy" && candidate.health > 0)
  );
  if (gameOutcome === "playing" && nextOutcome !== "playing") {
    gameOutcome = nextOutcome;
    paused = true;
    const pauseButton = document.querySelector<HTMLButtonElement>("#pause-button");
    if (pauseButton) {
      pauseButton.innerHTML = "<span>Ⅱ</span><small>KONIEC</small>";
      pauseButton.classList.add("paused");
    }
    const headings: Record<Exclude<GameOutcome, "playing">, { title: string; kicker: string; message: string }> = {
      victory: { title: "ZWYCIĘSTWO", kicker: "LORD PRZECIWNIKA POKONANY", message: "Twierdza przeciwnika upadła. Lord Castellum żyje, a dolina pozostaje pod Twoją kontrolą." },
      defeat: { title: "PORAŻKA", kicker: "LORD CASTELLUM POLEGŁ", message: "Władca nie żyje. Rozgrywka została zakończona." },
      draw: { title: "REMIS", kicker: "OBAJ LORDOWIE POLEGLI", message: "Obaj władcy zginęli w tym samym starciu. Rozgrywka została zakończona." }
    };
    const result = headings[gameOutcome];
    openDialog(result.title, result.kicker, '<p>' + result.message + '</p><p class="dialog-note">Zapisz stan końcowy przez menu opcji. Wczytanie starszego zapisu przywraca jego stan rozgrywki.</p>');
    setStatus(result.title + ". Symulacja została zatrzymana.");
    updateSelection();
  }
}

function panCamera(deltaSeconds: number): void {
  const speed = 520 * deltaSeconds;
  let dx = 0;
  let dy = 0;
  if (keysDown.has("arrowleft")) dx += 1;
  if (keysDown.has("arrowright")) dx -= 1;
  if (keysDown.has("arrowup")) dy += 1;
  if (keysDown.has("arrowdown")) dy -= 1;
  if (edgePointer) {
    const rect = viewport.getBoundingClientRect();
    const edge = 12;
    if (edgePointer.x <= rect.left + edge) dx += 1;
    else if (edgePointer.x >= rect.right - edge) dx -= 1;
    if (edgePointer.y <= rect.top + edge) dy += 1;
    else if (edgePointer.y >= rect.bottom - edge) dy -= 1;
  }
  if (dx || dy) {
    const length = Math.hypot(dx, dy) || 1;
    worldRoot.position.x += dx / length * speed;
    worldRoot.position.y += dy / length * speed;
  }
}

app.ticker.add((ticker) => {
  const deltaSeconds = Math.min(ticker.deltaMS / 1000, 0.05);
  // Camera navigation remains available during pause; simulation and unit motion do not.
  panCamera(deltaSeconds);
  minimapRefresh += ticker.deltaMS / 1000;
  if (minimapRefresh >= 0.15) {
    minimapRefresh = 0;
    renderMinimap();
  }
  if(networkRuntime){replicatedWorld?.interpolate(deltaSeconds);effulgence.update(performance.now()/1000);effulgence.render();renderSelectionOverlay();return;}
  if (paused) {
    updateVillagerVisuals(0, false);
    effulgence.update(performance.now() / 1000);
    effulgence.render();
    renderSelectionOverlay();
    return;
  }
  const populationBeforeTick = simulation.population;
  const reports = advanceSimulation(simulation, deltaSeconds);
  if (simulation.elapsedSeconds >= nextMarketTrade) {
    nextMarketTrade = simulation.elapsedSeconds + 5;
    if (gameOutcome === "playing" && Object.keys(marketThresholds).length && entities.some((entity) =>
      entity.team === "player" && entity.kind === "building" && entity.health > 0 && entity.id.startsWith("market-")
    )) {
      simulation.gold = runMarketOrders(simulation.logistics, simulation.gold, marketThresholds);
      syncResourceCounters(simulation);
      setResources();
      contextContent.querySelectorAll<HTMLElement>("[data-market-stock]").forEach((label) => {
        const resource = label.dataset.marketStock as ResourceId;
        label.textContent = wholeStock(totalResource(simulation, resource));
      });
    }
  }
  const botBuilds = advanceBotLordEconomy(botEconomy, simulation.elapsedSeconds);
  for (const build of botBuilds) {
    if (build.kind === "watchtower" && !buildBotWatchtower(build)) {
      refundBotResources(botEconomy, BOT_WATCHTOWER_COST);
      botEconomy.towerCount = Math.max(0, botEconomy.towerCount - 1);
    }
  }
  const botRaid = advanceBotLord(botLordState, simulation.elapsedSeconds);
  if (botRaid) launchBotRaid(botRaid);
  updateVillagerVisuals(deltaSeconds);
  if (simulation.population !== populationBeforeTick && reports.length === 0) {
    const change = simulation.population > populationBeforeTick ? "Nowy mieszkaniec dotarł do ogniska." : "Mieszkaniec opuścił zamek.";
    setStatus(change + " Ludność: " + simulation.population + "/" + simulation.housing + ", bezrobotni: " + simulation.unemployed + ".");
  }
  if (reports.length) {
    const latest = reports[reports.length - 1]!;
    setResources();
    const monthLabel = document.querySelector<HTMLElement>("#month-value");
    const populationLabel = document.querySelector<HTMLElement>("#population-value");
    const popularityLabel = document.querySelector<HTMLElement>("#popularity-value");
    if (monthLabel) monthLabel.textContent = `M${simulation.month}`;
    if (populationLabel) populationLabel.textContent = `${simulation.population}/${simulation.housing}`;
    if (popularityLabel) { popularityLabel.textContent = wholeNumber(simulation.popularity); popularityLabel.style.color = simulation.popularity >= 50 ? "#87966b" : "#a63832"; }
    updateScribe();
    updateVillagerVisuals(0);
    setStatus(`Rozliczenie miesiąca ${latest.month - 1}: żywność −${wholeNumber(latest.foodConsumed)}, złoto ${signedWhole(latest.taxes)}${latest.bribeCost ? `, łapówka −${wholeNumber(latest.bribeCost)}` : ""}, popularność ${signedWhole(latest.popularityChange)}. ${latest.messages.join(" ")}`);
  }
  updateCombat(deltaSeconds);
  const movingUnits = entities.filter(entity => entity.kind === "unit" && entity.health > 0);
  const crowd = new MovementCrowd(movingUnits.filter(unit=>!unit.garrisonId));
  let movePlans = 4;
  for (let i=0;i<movingUnits.length;i++) {
    const unit = movingUnits[(movementRoundRobin+i)%movingUnits.length]!;
    moveUnit(unit, deltaSeconds, crowd, () => {
      if (movePlans <= 0) return false;
      movePlans--; return true;
    });
  }
  if (movingUnits.length) movementRoundRobin = (movementRoundRobin+4)%movingUnits.length;
  updateGarrisons();
  updateMoatWork(deltaSeconds);
  moatUiRefresh += deltaSeconds;
  if (moatUiRefresh >= 0.4) {
    moatUiRefresh = 0;
    if (allSelected().some((entity) =>
      entity.fortificationKind === "moat-plan" || entity.fortificationKind === "moat" ||
      entity.id === "enemy-stockpile" || !!specialBuildingType(entity.id)
    )) renderSelectionPanel();
  }
  effulgence.update(performance.now() / 1000);
  effulgence.render();
  renderSelectionOverlay();
});

setMode("select");
setResources();
updateSpeedLabel();
centerCamera();
updateSelection();
const initialMonth = document.querySelector<HTMLElement>("#month-value");
const initialPopulation = document.querySelector<HTMLElement>("#population-value");
const initialPopularity = document.querySelector<HTMLElement>("#popularity-value");
if (initialMonth) initialMonth.textContent = `M${simulation.month}`;
if (initialPopulation) initialPopulation.textContent = `${simulation.population}/${simulation.housing}`;
if (initialPopularity) initialPopularity.textContent = wholeNumber(simulation.popularity);
renderBuildCategory();
if(!networkRuntime)updateVillagerVisuals(0);
renderMinimap();
updateScribe();
const viewportObserver=new ResizeObserver(resizeGameViewport);
viewportObserver.observe(viewport);
window.addEventListener("resize",resizeGameViewport);

/** The original renderer/UI consumes server snapshots instead of running the local simulation. */
let networkBusy=false,networkPolling=false,networkEpoch=0,networkPanelKey="",networkFinished=false;
function acceptNetwork(snapshot:MatchSnapshot):void{
 if(networkState&&snapshot.tick<networkState.tick&&snapshot.phase!=="finished")return;
 networkState=snapshot;const p=snapshot.players[snapshot.self]!;
 const changed=replicatedWorld!.apply(snapshot);
 simulation.gold=p.stock.gold;simulation.wood=p.stock.wood;simulation.stone=p.stock.stone;simulation.food=foodTotal(p.stock);
 simulation.population=p.population;simulation.housing=p.housing;simulation.unemployed=p.population-p.employed;simulation.elapsedSeconds=snapshot.elapsed;
 simulation.month=1+Math.floor(snapshot.elapsed/30);
 paused=snapshot.paused||snapshot.phase==="finished";
 setResources();
 const month=document.querySelector<HTMLElement>("#month-value"),population=document.querySelector<HTMLElement>("#population-value");
 if(month)month.textContent="M"+simulation.month;if(population)population.textContent=p.population+"/"+p.housing;
 for(const id of selectedIds)if(!replicatedWorld!.records.has(id))selectedIds.delete(id);
 if(changed){selectionOverlay.setSelection(allSelected());renderMinimap();}
 const selection=allSelected();
 // Keep buttons stable while stock/health changes every server tick. Only rebuild on
 // changes to actual available actions; update the health meter in-place.
 const key=JSON.stringify([selection.map(e=>{
   const r=replicatedWorld!.records.get(e.id),rule=r&&MATCH_BUILDINGS[r.type];
   const available=rule?.source?Object.entries(MATCH_UNITS).filter(([,u])=>u.source===rule.source).map(([id,u])=>p.population-p.employed>0&&p.stock.gold>=u.goldCost&&[...u.requirements,...(id==="knights"?["horse"]:[])].every(k=>p.stock[k as Resource]>=1)):null;
   return [e.id,r?.gateOpen,r?.output,r?.workers,r?.waiting,e.health<e.maxHealth,available];
 }),paused]);
 if(selection.length&&key!==networkPanelKey){networkPanelKey=key;updateSelection();}
 else if(selection.length){const meter=contextContent.querySelector<HTMLMeterElement>("meter");if(meter)meter.value=selection.reduce((s,e)=>s+100*e.health/Math.max(1,e.maxHealth),0)/selection.length;}

 if(snapshot.paused)setStatus("Oczekiwanie na połączenie przeciwnika.");
 if(snapshot.phase==="finished"&&!networkFinished){networkFinished=true;openDialog(snapshot.winner==="draw"?"REMIS":snapshot.winner===snapshot.self?"ZWYCIĘSTWO":"PORAŻKA","KONIEC MECZU",'<div class="dialog-row"><span>Mecz zakończony</span><button data-dialog-action="menu">Wróć do menu</button></div>');}
}
async function sendNetwork(command:MatchCommand):Promise<void>{
 if(!networkRuntime||networkBusy||paused)return;
 networkBusy=true;networkEpoch++;
 try{acceptNetwork(await networkRuntime.command(command));setStatus(command.type==="build"?"Wzniesiono budynek.":command.type==="recruit"?"Zrekrutowano jednostkę.":"Rozkaz przyjęty.");if(command.type==="build")setMode("select");}
 catch(error){setStatus(error instanceof Error?error.message:"Błąd rozkazu.");}
 finally{networkBusy=false;}
}
function initializeNetwork():void{
 if(!networkRuntime||!networkState)return;
 document.querySelector<HTMLElement>(".map-location b")!.textContent="Zamek graniczny · PvP";
 const popularity=document.querySelector<HTMLElement>("#popularity-value"),scribe=document.querySelector<HTMLElement>("#scribe-popularity");if(popularity)popularity.textContent="—";if(scribe)scribe.textContent="—";
 for(const id of ["pause-button","speed-down","speed-up","undo-button"]){const b=document.querySelector<HTMLButtonElement>("#"+id);if(b)b.disabled=true;}
 acceptNetwork(networkState);centerCamera();renderBuildCategory();
 setStatus("MULTIPLAYER · sterujesz własną armią, rozkazy wykonuje serwer.");
 window.setInterval(async()=>{
  if(networkPolling||networkBusy||networkFinished)return;
  networkPolling=true;const epoch=networkEpoch;
  try{const state=await networkRuntime.fetch();if(epoch===networkEpoch&&!networkBusy)acceptNetwork(state);}
  catch{setStatus("Połączenie z serwerem przerwane — ponawianie.");}
  finally{networkPolling=false;}
 },300);
}

if(networkRuntime)initializeNetwork();
