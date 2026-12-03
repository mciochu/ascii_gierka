import { productionBatch } from "./economy-rules.ts";
import { activeMap } from "../maps/active-map.ts";
import type {WorldPoint} from "./grid.ts";
import type {GatheringSource} from "./resource-nodes.ts";
/** Deterministic economy, civilian population, religion and fear systems for DOMINIUM. */
import {
  addStorage, consumeFood, storagesForBatch, createInitialLogistics, depositResource,
  availableResource, findStorageWithResource, getFoodTotal, getFoodTypes, getResourceTotal, getAvailableResourceTotal,
  releaseStorageReservation, reserveStorage,
  PRODUCTION_RECIPES, RESOURCE_DEFINITIONS, withdrawResource,
  type LogisticsState, type ResourceId, type StorageBuilding, type ProductionType
} from "./logistics.ts";
import { rustCall } from "./rust-engine.ts";
type RustStateResult<T> = { state: SimulationState; value: T };
type JsonRecord = Record<string, unknown>;

/** Reconcile Rust snapshots in place so the UI can safely keep entity references. */
function reconcileRustValue(target: unknown, source: unknown): unknown {
  if (Array.isArray(target) && Array.isArray(source)) {
    const existing = target.slice(),byId=new Map(existing.filter(v=>v&&typeof v==="object"&&"id" in v).map(v=>[(v as {id:unknown}).id,v]));
    const next = source.map((item, index) => {
      const id = item && typeof item === "object" && "id" in item
        ? (item as { id?: unknown }).id : undefined;
      const previous = id !== undefined
        ? byId.get(id)
        : existing[index];
      return reconcileRustValue(previous, item);
    });
    target.splice(0, target.length, ...next);
    return target;
  }
  if (target && source && typeof target === "object" && typeof source === "object" &&
      !Array.isArray(target) && !Array.isArray(source)) {
    const targetRecord = target as JsonRecord;
    const sourceRecord = source as JsonRecord;
    for (const key of Object.keys(targetRecord)) {
      if (!Object.hasOwn(sourceRecord,key)) delete targetRecord[key];
    }
    for (const [key, value] of Object.entries(sourceRecord)) {
      targetRecord[key]=reconcileRustValue(targetRecord[key],value);
    }
    return targetRecord;
  }
  return source;
}

function applyRustState(target: SimulationState, source: SimulationState): void {
  reconcileRustValue(target, source);
}

function updateFromRust<T>(operation: string, state: SimulationState, args: Record<string, unknown> = {}): T | null {
  const result = rustCall<RustStateResult<T>>(operation, state, args);
  if (!result) return null;
  applyRustState(state, result.state);
  return result.value;
}

export type RationLevel = 0 | 0.5 | 1 | 1.5 | 2;
export type TaxLevel = "bribe-generous" | "bribe-large" | "bribe-small" | "none" | "low" | "medium" | "high" | "heavy" | "extortionate" | "cruel";
export type WorksiteKind = "production" | "religion" | "inn" | "service" | "stable";
export const INN_MONTHLY_BEER=0.144;
const INN_CAPACITY=30,INN_RANGE=450,BEER_PER_RESIDENT=INN_MONTHLY_BEER/INN_CAPACITY;
export type ReligiousBuilding = "chapel" | "church" | "cathedral";
export const RELIGIOUS_SERVICE = {
  chapel: { range: 200, duration: 60, delay: 4 },
  church: { range: 350, duration: 90, delay: 3 },
  cathedral: { range: 525, duration: 120, delay: 2 },
} satisfies Record<ReligiousBuilding, { range:number; duration:number; delay:number }>;
export type FearObjectKind = "good" | "bad";
export type VillagerStatus = "idle" | "walking-to-work" | "working" | "returning-to-campfire" | "leaving" |
  "fetching-input" | "hauling-output" | "returning-to-work" | "waiting-at-storage" | "waiting-for-route" | "collecting-output" | "gathering" | "servicing";
export type VillagerRole = "laborer" | "priest";

export interface Villager {
  id: string;
  x: number;
  y: number;
  status: VillagerStatus;
  role: VillagerRole;
  worksiteId?: string;
  targetX?: number;
  targetY?: number;
  moveTarget?: { x: number; y: number };
  movementQueue: { x: number; y: number }[];
  blessedUntil: number;
  departureStartedAt?: number;
  departed?: boolean;
  blessingTargetId?: string;
  blessingReadyAt?: number;
  cargo?: { resource: ResourceId; amount: number }[];
  logisticsTask?: "fetch-input" | "deliver-output" | "collect-output";
  gatherReady?: boolean;
  serviceTarget?: {x:number;y:number;id?:string;villagerId?:string;col?:number;row?:number};
  serviceReadyAt?:number;
  routeRetryAt?:number;
  targetStorageId?: string;
  returnWorksiteId?: string;
  health?: number;
  illUntil?: number;
}

export interface Worksite {
  id: string;
  kind: WorksiteKind;
  requiredWorkers: number;
  workerIds: string[];
  /** False pauses this building and releases its workers back to the campfire. */
  enabled?: boolean;
  x: number;
  y: number;
  buildingType?: ReligiousBuilding;
  productionType?: ProductionType;
  productionProgress?: number;
  inputBuffer?: Partial<Record<ResourceId, number>>;
  pendingOutput?: { resource: ResourceId; amount: number };
  pendingOutputs?: { resource: ResourceId; amount: number }[];
  productionCycles?: number;
  outputVariant?: ResourceId;
  activeOutputVariant?: ResourceId;
  waitingReason?: string;
  sourceRequired?: boolean;
  sourceX?: number;
  sourceY?: number;
  sourceRetryAt?: number;
  oxTetherFor?: string | null;
  serviceType?: "well"|"water-pot"|"apothecary";
}

export interface FearObject {
  id: string;
  kind: FearObjectKind;
  x: number;
  y: number;
}

export interface SimulationState {
  month: number;
  speed: number;
  monthProgress: number;
  /** Most recent twelve actual month settlements; persisted in local saves. */
  monthlyHistory: MonthlyReport[];
  gold: number;
  food: number;
  wood: number;
  stone: number;
  popularity: number;
  population: number;
  housing: number;
  unemployed: number;
  ration: RationLevel;
  tax: TaxLevel;
  /** Null until the source specification provides an exact cost per villager. */
  bribeCostPerVillager: number | null;
  foodTypes: number;
  /** Legacy display counter; active taverns are derived from staffed inn worksites. */
  taverns: number;
  beerBarrels: number;
  churches: number;
  cathedrals: number;
  blessedShare: number;
  fear: number;
  villagers: Villager[];
  worksites: Worksite[];
  fearObjects: FearObject[];
  spawnProgress: number;
  elapsedSeconds: number;
  nextVillagerId: number;
  keepLost?: boolean;
  logistics: LogisticsState;
}

export const MONTH_LENGTH_SECONDS = 30;
export const MIN_GAME_SPEED = 20;
export const MAX_GAME_SPEED = 90;
export const CAMPFIRE: {readonly x:number;readonly y:number} = { get x(){return activeMap.start.campfire.x;}, get y(){return activeMap.start.campfire.y;} };
export const CAMPFIRE_IDLE_LIMIT = 24;
export const BLESSING_DURATION_SECONDS = 90;
export const VILLAGER_MOVE_SPEED = 76;
export const VILLAGER_HEALTH = 40;
export const ILLNESS_SECONDS = 45;

export const TAX_RULES: Record<TaxLevel, { label: string; popularity: number; goldPerVillager: number; bribe: number }> = {
  "bribe-generous": { label: "Hojna łapówka", popularity: 7, goldPerVillager: 0, bribe: 0 },
  "bribe-large": { label: "Duża łapówka", popularity: 5, goldPerVillager: 0, bribe: 0 },
  "bribe-small": { label: "Mała łapówka", popularity: 3, goldPerVillager: 0, bribe: 0 },
  none: { label: "Brak podatków", popularity: 1, goldPerVillager: 0, bribe: 0 },
  low: { label: "Niskie podatki", popularity: -2, goldPerVillager: 0.6, bribe: 0 },
  medium: { label: "Średnie podatki", popularity: -4, goldPerVillager: 0.8, bribe: 0 },
  high: { label: "Wysokie podatki", popularity: -6, goldPerVillager: 1, bribe: 0 },
  heavy: { label: "Uciążliwe podatki", popularity: -8, goldPerVillager: 1.2, bribe: 0 },
  extortionate: { label: "Złodziejskie podatki", popularity: -12, goldPerVillager: 1.4, bribe: 0 },
  cruel: { label: "Okrutne podatki", popularity: -16, goldPerVillager: 1.8, bribe: 0 }
};

// Runtime-local configuration; not part of legacy save or Rust JSON ABI.
const factionCampfires=new WeakMap<SimulationState,{x:number;y:number}>();
export function simulationCampfire(state:SimulationState):{x:number;y:number}{return factionCampfires.get(state)??CAMPFIRE;}
export function restoreFactionCampfire(state:SimulationState,origin:{x:number;y:number}):void{factionCampfires.set(state,{...origin});}
export function campfireIdlePosition(index: number,origin=CAMPFIRE): { x: number; y: number } {
  const rustPosition = rustCall<{ x: number; y: number }>("campfire_idle_position", null, { index });
  if (rustPosition) return {x:rustPosition.x+origin.x-1228,y:rustPosition.y+origin.y-1015};
  const safeIndex = Math.max(0, Math.trunc(index));
  const angle = safeIndex * 2.399963229728653;
  const radius = 24 + Math.sqrt(safeIndex) * 15;
  return { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
}

function makeVillager(id: string, index: number, x = CAMPFIRE.x, y = CAMPFIRE.y): Villager {
  const idle = campfireIdlePosition(index);
  return {
    id,
    x: x === CAMPFIRE.x && y === CAMPFIRE.y ? idle.x : x,
    y: x === CAMPFIRE.x && y === CAMPFIRE.y ? idle.y : y,
    status: "idle",
    role: "laborer",
    movementQueue: [],
    blessedUntil: 0
  };
}

export function assignAvailableWorkers(state: SimulationState): number {
  const rustValue = updateFromRust<number>("assign_available_workers", state);
  if (rustValue !== null) return rustValue;
  let assigned = 0;
  for (const site of state.worksites) {
    if (site.enabled === false) continue;
    while (site.workerIds.length < site.requiredWorkers) {
      const villager = state.villagers.find((candidate) => candidate.status === "idle");
      if (!villager) break;
      villager.status = "walking-to-work";
      villager.role = site.kind === "religion" ? "priest" : "laborer";
      villager.worksiteId = site.id;
      villager.targetX = site.x;
      villager.targetY = site.y;
      villager.moveTarget = undefined;
      villager.movementQueue = [];
      site.workerIds.push(villager.id);
      assigned += 1;
    }
  }
  syncPopulationCounters(state);
  return assigned;
}

export function syncPopulationCounters(state: SimulationState): void {
  // Derived presentation counters do not need a full mutable-state WASM round trip.
  state.population = state.villagers.length;
  state.unemployed = state.villagers.filter((villager) => villager.status === "idle").length;
  state.churches = state.worksites.filter((site) => site.kind === "religion" && site.buildingType === "church").length;
  state.cathedrals = state.worksites.filter((site) => site.kind === "religion" && site.buildingType === "cathedral").length;
  state.taverns = activeInnCount(state);
}

export function addWorksite(state: SimulationState, site: Worksite): void {
  if (updateFromRust<number>("add_worksite", state, { site }) !== null) return;
  state.worksites.push({ ...site, enabled: site.enabled !== false, workerIds: [] });
  assignAvailableWorkers(state);
}

function releaseWorksiteWorkers(state: SimulationState, worksiteId: string): void {
  for (const villager of state.villagers) {
    if (villager.worksiteId !== worksiteId) continue;
    villager.worksiteId = undefined;
    villager.role = "laborer";
    villager.status = "returning-to-campfire";
    villager.targetX = undefined;
    villager.targetY = undefined;
    villager.moveTarget = undefined;
    villager.movementQueue = [];
    villager.blessingTargetId = undefined;
    villager.blessingReadyAt = undefined;
  }
}

/** Pause/resume a staffed building. Released workers walk back to the campfire. */
export function setWorksiteEnabled(state: SimulationState, worksiteId: string, enabled: boolean): boolean {
  const rustValue = updateFromRust<boolean>("set_worksite_enabled", state, { worksiteId, enabled });
  if (rustValue !== null) return rustValue;
  const site = state.worksites.find((candidate) => candidate.id === worksiteId);
  if (!site || (site.enabled !== false) === enabled) return false;
  site.enabled = enabled;
  if (!enabled) {
    releaseWorksiteWorkers(state, worksiteId);
    site.workerIds = [];
    assignAvailableWorkers(state);
  } else {
    assignAvailableWorkers(state);
  }
  syncPopulationCounters(state);
  return true;
}

export function removeWorksite(state: SimulationState, worksiteId: string): void {
  if (updateFromRust<boolean>("remove_worksite", state, { worksiteId }) !== null) return;
  const index = state.worksites.findIndex((site) => site.id === worksiteId);
  if (index < 0) return;
  state.worksites.splice(index, 1);
  releaseWorksiteWorkers(state, worksiteId);
  assignAvailableWorkers(state);
  syncPopulationCounters(state);
}

export function createSimulation(): SimulationState {
  const rustState = rustCall<SimulationState>("create_simulation");
  if (rustState) {
    if(activeMap.id===1){
      for(const v of rustState.villagers){v.x+=CAMPFIRE.x-1228;v.y+=CAMPFIRE.y-1015;}
      for(const site of rustState.worksites)if(site.id==="mill"){site.x=activeMap.start.mill.x;site.y=activeMap.start.mill.y;}
      rustState.logistics=createInitialLogistics();
      for(const v of rustState.villagers){const site=rustState.worksites.find(s=>s.id===v.worksiteId);if(site){v.targetX=site.x;v.targetY=site.y;}}
      assignAvailableWorkers(rustState);
    }
    return rustState;
  }
  const state: SimulationState = {
    month: 1, speed: 40, monthProgress: 0, monthlyHistory: [],
    gold: 1240, food: 860, wood: 340, stone: 210,
    popularity: 65, population: 8, housing: 8, unemployed: 8,
    ration: 1, tax: "none", bribeCostPerVillager: null, foodTypes: 1, taverns: 0, beerBarrels: 0,
    churches: 0, cathedrals: 0, blessedShare: 0, fear: 0,
    villagers: Array.from({ length: 8 }, (_, index) => makeVillager("villager-" + (index + 1), index)),
    worksites: [{ id: "mill", kind: "production", requiredWorkers: 3, workerIds: [], enabled: true, ...activeMap.start.mill }],
    fearObjects: [],
    spawnProgress: 0,
    elapsedSeconds: 0,
    nextVillagerId: 9,
    logistics: createInitialLogistics()
  };
  state.worksites[0]!.productionType = "mill";
  state.worksites[0]!.productionProgress = 0;
  syncResourceCounters(state);
  assignAvailableWorkers(state);
  return state;
}

/** Legacy HUD totals are derived from the contents of physical warehouses. */
export function syncResourceCounters(state: SimulationState): void {
  // Inventory is already authoritative; read derived totals without serializing workers.
  state.food = getFoodTotal(state.logistics);
  state.foodTypes = getFoodTypes(state.logistics);
  state.wood = getResourceTotal(state.logistics, "wood");
  state.stone = getResourceTotal(state.logistics, "stone");
  state.beerBarrels = getResourceTotal(state.logistics, "beer");
}

export function totalResource(state: SimulationState, resource: ResourceId): number {
  return getResourceTotal(state.logistics, resource);
}

export function addStorageBuilding(state: SimulationState, storage: StorageBuilding): boolean {
  return addStorage(state.logistics, storage);
}

export function depositStoredResource(state: SimulationState, storageId: string, resource: ResourceId, amount: number): number {
  const rustValue = updateFromRust<number>("deposit_stored_resource", state, { storageId, resource, amount });
  if (rustValue !== null) return rustValue;
  const storage = state.logistics.storages.find((candidate) => candidate.id === storageId);
  if (!storage) return 0;
  const accepted = depositResource(storage, resource, amount);
  syncResourceCounters(state);
  return accepted;
}

export function withdrawStoredResource(state: SimulationState, storageId: string, resource: ResourceId, amount: number): number {
  const storage = state.logistics.storages.find((candidate) => candidate.id === storageId);
  if (!storage) return 0;
  const taken = withdrawResource(storage, resource, amount);
  syncResourceCounters(state);
  return taken;
}

export function spendStoredResource(state: SimulationState, resource: ResourceId, amount: number): boolean {
  const rustValue = updateFromRust<boolean>("spend_stored_resource", state, { resource, amount });
  if (rustValue !== null) return rustValue;
  if (!Number.isFinite(amount) || amount < 0 || getAvailableResourceTotal(state.logistics, resource) + 0.000001 < amount) return false;
  let remaining = amount;
  for (const storage of state.logistics.storages.filter((candidate) => candidate.type === RESOURCE_DEFINITIONS[resource].storage)) {
    remaining -= withdrawResource(storage, resource, remaining);
    if (remaining <= 0.000001) break;
  }
  syncResourceCounters(state);
  return remaining <= 0.000001;
}

export function consumeStoredFood(state: SimulationState, amount: number): number {
  const rustValue = updateFromRust<number>("consume_stored_food", state, { amount });
  if (rustValue !== null) return rustValue;
  const consumed = consumeFood(state.logistics, amount);
  syncResourceCounters(state);
  return consumed;
}

export function storeResource(state: SimulationState, storageId: string, resource: ResourceId, amount: number): number {
  return depositStoredResource(state, storageId, resource, amount);
}

export function releaseInvalidStorageReservations(state: SimulationState): void {
  const stores = state.logistics.storages.filter(storage => storage.reservations);
  if (!stores.length) return;
  const villagers = new Map(state.villagers.map(villager => [villager.id, villager]));
  const activeSites = new Set(state.worksites.filter(site => site.enabled !== false).map(site => site.id));
  for (const storage of stores) {
    for (const [workerId, reservation] of Object.entries(storage.reservations!)) {
      const villager = villagers.get(workerId);
      const activeSite = activeSites.has(villager?.returnWorksiteId ?? "");
      const pickup = activeSite && villager?.logisticsTask === "fetch-input";
      const delivery = villager?.logisticsTask === "deliver-output" && !!villager.cargo?.length;
      const collection = activeSite && villager?.logisticsTask === "collect-output";
      if (villager?.targetStorageId !== storage.id || villager.status === "leaving" ||
          (reservation.direction === "input" ? !pickup : !delivery && !collection)) {
        releaseStorageReservation(storage, workerId);
      }
    }
  }
}

/** Called when a worker physically reaches the storage selected for an input delivery. */
export function worksiteInput(site:Worksite|undefined):{resource:ResourceId;amount:number}|undefined {
  if(site?.kind==="inn")return {resource:"beer",amount:1};
  const input=site?.productionType?PRODUCTION_RECIPES[site.productionType].input:undefined;
  return input?{...input,amount:Math.max(0,input.amount-(site?.inputBuffer?.[input.resource]??0))}:undefined;
}

export function pickupProductionInput(state: SimulationState, villagerId: string, physicalLimit?:number): boolean {
  const villager = state.villagers.find((candidate) => candidate.id === villagerId);
  if (!villager || villager.status !== "fetching-input" || villager.logisticsTask !== "fetch-input" || villager.cargo?.length) return false;
  const site = state.worksites.find((candidate) => candidate.id === villager.returnWorksiteId);
  const input = worksiteInput(site);
  const source = state.logistics.storages.find((storage) => storage.id === villager.targetStorageId);
  if (!site || !input || !source || source.type !== RESOURCE_DEFINITIONS[input.resource].storage) return false;
  const reservation = source.reservations?.[villager.id];
  if (reservation?.direction === "input") releaseStorageReservation(source, villager.id);
  const needed=physicalLimit===undefined?input.amount:Math.min(input.amount,physicalLimit);
  const taken = availableResource(source, input.resource) >= needed
    ? withdrawResource(source, input.resource, needed)
    : 0;
  if (taken < needed) {
    site.waitingReason = "Brak surowca wejściowego: " + RESOURCE_DEFINITIONS[input.resource].name;
    villager.status = "returning-to-work";
    villager.logisticsTask = undefined;
    villager.targetStorageId = undefined;
    villager.returnWorksiteId = site.id;
    syncResourceCounters(state);
    return false;
  }
  villager.cargo = [{ resource: input.resource, amount: taken }];
  villager.targetStorageId = undefined;
  villager.status = "returning-to-work";
  site.waitingReason = undefined;
  syncResourceCounters(state);
  return true;
}

/** Called when a courier carrying recipe input physically returns to its worksite. */
export function completeProductionInputDelivery(state: SimulationState, villagerId: string): boolean {
  const villager = state.villagers.find((candidate) => candidate.id === villagerId);
  if (!villager || villager.status !== "returning-to-work" || villager.logisticsTask !== "fetch-input" || !villager.cargo?.length) return false;
  const site = state.worksites.find((candidate) => candidate.id === villager.returnWorksiteId);
  if (!site) return false;
  site.inputBuffer ??= {};
  for (const item of villager.cargo) site.inputBuffer[item.resource] = (site.inputBuffer[item.resource] ?? 0) + item.amount;
  villager.cargo = undefined;
  villager.logisticsTask = undefined;
  villager.targetStorageId = undefined;
  villager.returnWorksiteId = undefined;
  villager.status = "working";
  return true;
}

/** Progresses only while all required workers are at their building and physical stock exists. */
/** Assign a physical collection task; the ox does not acquire cargo at a remote tether. */
function dispatchOutput(state:SimulationState,site:Worksite,carrier:Villager,batch:{resource:ResourceId;amount:number}[],ox:boolean):boolean{
 const target=storagesForBatch(state.logistics,batch,site)[0];
 if(!target){site.waitingReason="Magazyn docelowy jest pełny lub niedostępny";return false;}
 if(!reserveStorage(target,carrier.id,"output",batch))return false;
 carrier.returnWorksiteId=site.id;carrier.targetStorageId=target.id;carrier.moveTarget=undefined;carrier.movementQueue=[];
 if(ox){carrier.status="collecting-output";carrier.logisticsTask="collect-output";site.waitingReason="Wół odbiera bloki kamienia";}
 else{carrier.cargo=batch.map(item=>({...item}));carrier.logisticsTask="deliver-output";carrier.status="hauling-output";site.pendingOutputs=undefined;site.pendingOutput=undefined;site.waitingReason="Transport produktu";}
 carrier.gatherReady=false;
 return true;
}
export function collectProductionOutput(state:SimulationState,villagerId:string):boolean{
 const v=state.villagers.find(v=>v.id===villagerId);
 if(!v||v.status!=="collecting-output"||v.logisticsTask!=="collect-output")return false;
 const site=state.worksites.find(w=>w.id===v.returnWorksiteId);
 const batch=site?.pendingOutputs??(site?.pendingOutput?[site.pendingOutput]:[]);
 let target=state.logistics.storages.find(s=>s.id===v.targetStorageId&&s.reservations?.[v.id]?.direction==="output");
 if(!target&&site&&batch.length){
  const alternative=storagesForBatch(state.logistics,batch,site)[0];
  if(alternative&&reserveStorage(alternative,v.id,"output",batch))target=alternative;
 }
 if(!site||site.enabled===false||!batch.length||!target){
  if(target)releaseStorageReservation(target,v.id);
  v.status="returning-to-work";v.logisticsTask=undefined;v.returnWorksiteId=v.worksiteId;v.targetStorageId=undefined;return false;
 }
 v.cargo=batch.map(item=>({...item}));v.logisticsTask="deliver-output";v.status="hauling-output";v.targetStorageId=target.id;
 site.pendingOutputs=undefined;site.pendingOutput=undefined;site.waitingReason="Transport produktu";return true;
}

/** All required workers, a valid physical source, inputs, and capacity govern output. */
export interface GatheringWork {
  available(source:GatheringSource,point:WorldPoint):boolean;
  find(site:Worksite,source:GatheringSource):WorldPoint|null;
  harvest(source:GatheringSource,point:WorldPoint):boolean;
}

export function advanceProduction(state: SimulationState, deltaSeconds: number, gathering?:GatheringWork): void {
 const delta=Math.max(0,deltaSeconds);if(delta<=0)return;
 releaseInvalidStorageReservations(state);
 const villagers=new Map(state.villagers.map(v=>[v.id,v]));
 const workMultiplier=getFearWorkMultiplier(state.fear);
 for(const site of state.worksites){
  if(site.kind==="inn"){
   if(site.enabled===false){site.waitingReason="Wstrzymano";continue;}
   const keeper=villagers.get(site.workerIds[0]??"");if(!keeper){site.waitingReason="Brak karczmarza";continue;}
   if(keeper.status!=="working"){site.waitingReason="Oczekiwanie na karczmarza";continue;}
   if((site.inputBuffer?.beer??0)>=INN_MONTHLY_BEER){site.waitingReason="Obsługuje mieszkańców";continue;}
   const source=findStorageWithResource(state.logistics,"beer",1,site);
   if(!source||!reserveStorage(source,keeper.id,"input",[{resource:"beer",amount:1}])){site.waitingReason="Brak piwa";continue;}
   keeper.returnWorksiteId=site.id;keeper.logisticsTask="fetch-input";keeper.targetStorageId=source.id;keeper.status="fetching-input";keeper.moveTarget=undefined;keeper.movementQueue=[];site.waitingReason="Dostawa piwa";continue;
  }
  if(!site.productionType)continue;
  if(site.enabled===false){site.waitingReason="Wstrzymano";continue;}
  const recipe=PRODUCTION_RECIPES[site.productionType];
  const workers=site.workerIds.map(id=>villagers.get(id)).filter((v):v is Villager=>!!v);
  if(workers.length<recipe.workers){site.waitingReason="Brak pracowników";continue;}
  if(workers.some(w=>w.status!=="working")){site.waitingReason=workers.some(w=>w.status==="waiting-for-route")?"Brak dostępnej drogi":workers.some(w=>w.status==="fetching-input")?"Pobieranie surowca":workers.some(w=>w.cargo?.length)?"Transport produktu":"Oczekiwanie na pracownika";continue;}
  const oxCarrier=recipe.requiresOx?state.worksites.filter(w=>w.oxTetherFor===site.id&&w.enabled!==false).flatMap(w=>w.workerIds.map(id=>villagers.get(id))).find((v):v is Villager=>!!v&&v.status==="working"):undefined;
  const pending=site.pendingOutputs??(site.pendingOutput?[site.pendingOutput]:[]);
  const carrier=oxCarrier??workers[0]!;
  if(pending.length){
   if(recipe.requiresOx&&!oxCarrier){site.waitingReason="Bufor pełny. Oczekiwanie na wołu";continue;}
   if(recipe.requiresOx&&state.villagers.some(v=>v.returnWorksiteId===site.id&&v.logisticsTask==="collect-output")){site.waitingReason="Wół odbiera bloki kamienia";continue;}
   dispatchOutput(state,site,carrier,pending,!!oxCarrier);continue;
  }
  if(recipe.input){
   const buffered=site.inputBuffer?.[recipe.input.resource]??0,progress=site.productionProgress??0;
   if(progress<=0&&buffered<recipe.input.amount){
    const request={...recipe.input,amount:recipe.input.amount-buffered};
    const source=findStorageWithResource(state.logistics,request.resource,request.amount,site);
    if(!source||!reserveStorage(source,carrier.id,"input",[request])){site.waitingReason="Brak surowca wejściowego: "+RESOURCE_DEFINITIONS[recipe.input.resource].name;continue;}
    carrier.cargo=undefined;carrier.returnWorksiteId=site.id;carrier.logisticsTask="fetch-input";carrier.targetStorageId=source.id;carrier.status="fetching-input";carrier.moveTarget=undefined;carrier.movementQueue=[];site.waitingReason="Pobieranie surowca";continue;
   }
   if(progress<=0){site.inputBuffer??={};const remaining=buffered-recipe.input.amount;if(remaining<=1e-6)delete site.inputBuffer[recipe.input.resource];else site.inputBuffer[recipe.input.resource]=remaining;}
  }
  const naturalSource=recipe.source==="forest"||recipe.source==="deer"?recipe.source:undefined;
  let source=site.sourceX!==undefined&&site.sourceY!==undefined?{x:site.sourceX,y:site.sourceY}:null;
  if(naturalSource&&gathering&&(!source||!gathering.available(naturalSource,source))){
   if((site.sourceRetryAt??0)>state.elapsedSeconds)continue;
   source=gathering.find(site,naturalSource);
   site.sourceX=source?.x;site.sourceY=source?.y;
   site.sourceRetryAt=source?undefined:state.elapsedSeconds+4;
   site.productionProgress=0;
   carrier.gatherReady=false;
  }
  if(site.sourceRequired&&!source){site.waitingReason="Brak źródła surowca";continue;}
  // Gatherers walk to the source before progressing the cycle.
  if(["forest","deer"].includes(recipe.source)&&site.sourceX!==undefined&&site.sourceY!==undefined&&!carrier.gatherReady){
   carrier.status="gathering";carrier.moveTarget=undefined;carrier.movementQueue=[];site.waitingReason="Droga do źródła surowca";continue;
  }
  if(!(site.productionProgress??0))site.activeOutputVariant=site.outputVariant??recipe.output.resource;
  const illness=workers.some(v=>(v.illUntil??0)>state.elapsedSeconds)?0.7:1;
  site.waitingReason=undefined;site.productionProgress=(site.productionProgress??0)+delta*workMultiplier*illness;
  if(site.productionProgress>=recipe.cycleSeconds){
   if(naturalSource&&gathering&&(!source||!gathering.harvest(naturalSource,source)))continue;
   site.productionProgress=0;site.productionCycles=(site.productionCycles??0)+1;
   site.pendingOutputs=productionBatch(site.productionType,site.productionCycles,site.activeOutputVariant??site.outputVariant);site.activeOutputVariant=undefined;site.pendingOutput=undefined;
   if(recipe.requiresOx&&!oxCarrier)site.waitingReason="Bufor pełny. Oczekiwanie na wołu";
   else dispatchOutput(state,site,carrier,site.pendingOutputs,!!oxCarrier);
  }
 }
}

export interface PopularityModifiers {
  ration: number;
  variety: number;
  tax: number;
  beer: number;
  religionPassive: number;
  blessings: number;
  fear: number;
  total: number;
}

export interface MonthlyReport {
  month: number;
  foodConsumed: number;
  beerConsumed?: number;
  taxes: number;
  bribeCost: number;
  popularityChange: number;
  spawnedVillagers: number;
  leftVillagers: number;
  messages: string[];
  modifiers: PopularityModifiers;
  unemployed: number;
  population: number;
}

export function calculateFearFactor(objects: FearObject[], population: number): number {
  const rustValue = rustCall<number>("calculate_fear_factor", null, { objects, population });
  if (rustValue !== null) return rustValue;
  if (objects.length === 0 || population <= 0) return 0;
  const good = objects.filter((object) => object.kind === "good").length;
  const bad = objects.filter((object) => object.kind === "bad").length;
  const difference = good - bad;
  if (difference === 0) return 0;
  const levels = Math.floor((Math.abs(difference) * 15) / Math.max(1, population));
  return Math.sign(difference) * Math.min(5, levels);
}

export function getFearWorkMultiplier(fear: number): number {
  const rustValue = rustCall<number>("fear_work_multiplier", null, { fear });
  if (rustValue !== null) return rustValue;
  const level = Math.max(-5, Math.min(5, Math.trunc(fear)));
  return level > 0 ? 1 - level * 0.1 : 1 + Math.abs(level) * 0.1;
}

export function getFearDamageMultiplier(fear: number): number {
  const rustValue = rustCall<number>("fear_damage_multiplier", null, { fear });
  if (rustValue !== null) return rustValue;
  const level = Math.max(-5, Math.min(5, Math.trunc(fear)));
  return 1 + level * 0.05;
}

export function activeInnCount(state: SimulationState): number {
  const working=new Set(state.villagers.filter(v=>v.status==="working").map(v=>v.id));
  return state.worksites.filter((site) =>
    site.kind === "inn" && site.enabled !== false && (site.inputBuffer?.beer??0)+1e-6>=INN_MONTHLY_BEER && site.workerIds.some((id) =>
      working.has(id)
    )
  ).length;
}

function serveBeer(state:SimulationState,consume=false):{bonus:number;consumed:number} {
  const residents=state.villagers.filter(v=>v.status!=="leaving");
  const working=new Set(residents.filter(v=>v.status==="working").map(v=>v.id));
  const served=new Set<string>();
  let consumed=0;
  for(const site of state.worksites){
    if(site.kind!=="inn"||site.enabled===false||!site.workerIds.some(id=>working.has(id)))continue;
    const stock=site.inputBuffer?.beer??0,capacity=Math.min(INN_CAPACITY,Math.floor((stock+1e-8)/BEER_PER_RESIDENT));
    if(capacity<=0)continue;
    const distance=(v:Villager)=>(v.x-site.x)**2+(v.y-site.y)**2;
    const customers=residents.filter(v=>!served.has(v.id)&&distance(v)<=INN_RANGE**2)
      .sort((a,b)=>distance(a)-distance(b)).slice(0,capacity);
    for(const villager of customers)served.add(villager.id);
    const beer=customers.length*BEER_PER_RESIDENT;
    consumed+=beer;
    if(consume&&beer>0)site.inputBuffer!.beer=Math.max(0,stock-beer);
  }
  const coverage=served.size/Math.max(1,residents.length);
  return {bonus:Math.floor(coverage*4)*2,consumed};
}

export function updateBlessedShare(state: SimulationState): number {
  const rustValue = updateFromRust<number>("update_blessed_share", state);
  if (rustValue !== null) return rustValue;
  const civilians = state.villagers.filter((villager) => villager.status !== "leaving");
  const blessed = civilians.filter((villager) => villager.blessedUntil > state.elapsedSeconds).length;
  state.blessedShare = civilians.length > 0 ? blessed / civilians.length : 0;
  return state.blessedShare;
}

function removeWorkerFromSite(state: SimulationState, villagerId: string): void {
  for (const site of state.worksites) {
    const index = site.workerIds.indexOf(villagerId);
    if (index >= 0) site.workerIds.splice(index, 1);
  }
}

export function loseVillager(state: SimulationState, villagerId: string): void {
  const index = state.villagers.findIndex(villager => villager.id === villagerId);
  if (index < 0) return;
  state.villagers.splice(index, 1);
  removeWorkerFromSite(state, villagerId);
  releaseInvalidStorageReservations(state);
  assignAvailableWorkers(state);
  syncPopulationCounters(state);
}

function startVillagerDeparture(state: SimulationState): boolean {
  // A civilian carrying goods must finish the delivery before the population can dismiss them.
  const leaving = state.villagers
    .filter((villager) => villager.status !== "leaving" && !villager.cargo?.length)
    .sort((left, right) => {
      const leftSite = state.worksites.find((site) => site.id === left.worksiteId);
      const rightSite = state.worksites.find((site) => site.id === right.worksiteId);
      const leftProduction = leftSite?.kind === "production" ? 1 : 0;
      const rightProduction = rightSite?.kind === "production" ? 1 : 0;
      return rightProduction - leftProduction;
    })[0];
  if (!leaving) return false;
  removeWorkerFromSite(state, leaving.id);
  leaving.status = "leaving";
  leaving.departureStartedAt = state.elapsedSeconds;
  leaving.role = "laborer";
  leaving.worksiteId = undefined;
  leaving.targetX = undefined;
  leaving.targetY = undefined;
  leaving.moveTarget = undefined;
  leaving.movementQueue = [];
  syncPopulationCounters(state);
  return true;
}

function createNewVillager(state: SimulationState): Villager {
  const id = "villager-" + state.nextVillagerId++;
  const position = campfireIdlePosition(state.villagers.length,simulationCampfire(state));
  const villager = makeVillager(id, state.villagers.length, position.x, position.y);
  state.villagers.push(villager);
  assignAvailableWorkers(state);
  syncPopulationCounters(state);
  return villager;
}

/** Continuous campfire growth. Higher popularity fills the ring faster; 100 popularity means one new peasant per game month. */
/** Rust's fixed legacy campfire is translated only for newly spawned villagers. */
function relocateRustSpawns(state:SimulationState, previousNextId:number):void {
  const origin=simulationCampfire(state);
  if(origin.x===1228&&origin.y===1015)return;
  for(const v of state.villagers)if(Number(v.id.replace("villager-",""))>=previousNextId){
    v.x+=origin.x-1228;v.y+=origin.y-1015;
  }
}

export function advancePopulation(state: SimulationState, scaledDeltaSeconds: number): number {
  const previousNextId=state.nextVillagerId;
  const rustValue = updateFromRust<number>("advance_population", state, { deltaSeconds: scaledDeltaSeconds });
  if (rustValue !== null) {
    if(rustValue>0)relocateRustSpawns(state,previousNextId);
    return rustValue;
  }
  const delta = Math.max(0, scaledDeltaSeconds);
  state.elapsedSeconds += delta;
  state.villagers = state.villagers.filter((villager) =>
    villager.status !== "leaving" || (!villager.departed && state.elapsedSeconds - (villager.departureStartedAt ?? state.elapsedSeconds) < 60)
  );
  // A villager can disappear after reaching the map edge (or the timeout). Refresh
  // counters before evaluating housing and campfire limits, not only on early returns.
  syncPopulationCounters(state);
  if (state.keepLost || state.popularity < 50 || state.population >= state.housing || state.unemployed >= CAMPFIRE_IDLE_LIMIT) {
    if (state.keepLost || state.popularity < 50) state.spawnProgress = 0;
    syncPopulationCounters(state);
    updateBlessedShare(state);
    return 0;
  }
  state.spawnProgress += (delta / MONTH_LENGTH_SECONDS) * (state.popularity / 100);
  let spawned = 0;
  while (state.spawnProgress >= 1 && state.population < state.housing && state.unemployed < CAMPFIRE_IDLE_LIMIT) {
    state.spawnProgress -= 1;
    createNewVillager(state);
    spawned += 1;
  }
  updateBlessedShare(state);
  return spawned;
}

/** Consumes one idle civilian from the campfire. Soldiers are not part of housing or food consumption. */
export function recruitFromCampfire(state: SimulationState): boolean {
  const rustValue = updateFromRust<boolean>("recruit_from_campfire", state);
  if (rustValue !== null) return rustValue;
  const index = state.villagers.findIndex((villager) => villager.status === "idle");
  if (index < 0) return false;
  state.villagers.splice(index, 1);
  syncPopulationCounters(state);
  return true;
}

export function setHovelCapacity(state: SimulationState, delta: number): void {
  const rustState = rustCall<SimulationState>("set_hovel_capacity", state, { delta });
  if (rustState) { applyRustState(state, rustState); return; }
  state.housing = Math.max(8, state.housing + Math.trunc(delta) * 8);
}

function passiveReligion(state: SimulationState): number {
  const working = new Set(state.villagers.filter(v => v.status === "working").map(v => v.id));
  const active = state.worksites.filter(site => site.kind === "religion" && site.enabled !== false && site.workerIds.some(id => working.has(id)));
  return Number(active.some(site => site.buildingType === "church")) + 2 * Number(active.some(site => site.buildingType === "cathedral"));
}

export function getPopularityModifiers(state: SimulationState): PopularityModifiers {
  const rustValue = updateFromRust<PopularityModifiers>("get_popularity_modifiers", state);
  if (rustValue !== null) return rustValue;
  syncPopulationCounters(state);
  syncResourceCounters(state);
  state.fear = calculateFearFactor(state.fearObjects, state.population);
  const tax = TAX_RULES[state.tax];
  const effectiveRation: RationLevel = state.food <= 0 ? 0 : state.ration;
  const consumptionPerVillager: Record<RationLevel, number> = { 0: 0, 0.5: 0.1, 1: 0.2, 1.5: 0.32, 2: 0.4 };
  const requestedFood = state.population * consumptionPerVillager[effectiveRation];
  const rationModifier = requestedFood > state.food + 0.0001
    ? -8
    : ({ 0: -8, 0.5: -4, 1: 0, 1.5: 4, 2: 8 } as Record<RationLevel, number>)[effectiveRation];
  const varietyModifier = effectiveRation > 0 ? Math.max(0, Math.min(3, Math.trunc(state.foodTypes) - 1)) : 0;
  const isBribe = !state.keepLost && state.tax.startsWith("bribe-");
  const bribeCost = isBribe && state.bribeCostPerVillager !== null
    ? state.population * Math.max(0, state.bribeCostPerVillager) : 0;
  const bribePaid = isBribe && state.bribeCostPerVillager !== null && state.gold >= bribeCost;
  const taxModifier = state.keepLost ? 0 : isBribe ? (bribePaid ? tax.popularity : 0) : tax.popularity;
  const beerModifier = serveBeer(state).bonus;
  const religionPassive = passiveReligion(state);
  const blessings = Math.round(Math.max(0, Math.min(1, state.blessedShare)) * 8);
  const fear = Math.max(-5, Math.min(5, Math.trunc(state.fear)));
  const total = rationModifier + varietyModifier + taxModifier + beerModifier + religionPassive + blessings + fear;
  return { ration: rationModifier, variety: varietyModifier, tax: taxModifier, beer: beerModifier, religionPassive, blessings, fear, total };
}

export function settleMonth(state: SimulationState): MonthlyReport {
  const rustValue = updateFromRust<MonthlyReport>("settle_month", state);
  if (rustValue !== null) return rustValue;
  const messages: string[] = [];
  syncPopulationCounters(state);
  syncResourceCounters(state);
  const tax = TAX_RULES[state.tax];
  const effectiveRation: RationLevel = state.food <= 0 ? 0 : state.ration;
  const consumptionPerVillager: Record<RationLevel, number> = { 0: 0, 0.5: 0.1, 1: 0.2, 1.5: 0.32, 2: 0.4 };
  const requestedFood = state.population * consumptionPerVillager[effectiveRation];
  const foodConsumed = consumeStoredFood(state, requestedFood);
  const shortage = requestedFood > 0 && foodConsumed + 0.0001 < requestedFood;
  if(shortage||effectiveRation===0&&state.ration>0){
    const patient=state.villagers.find(v=>v.status!=="leaving"&&(v.illUntil??0)<=state.elapsedSeconds);
    if(patient){
      patient.illUntil=state.elapsedSeconds+ILLNESS_SECONDS;
      messages.push("Niedożywiony mieszkaniec zachorował i pracuje wolniej.");
    }
  }
  const rationModifier = shortage
    ? -8
    : ({ 0: -8, 0.5: -4, 1: 0, 1.5: 4, 2: 8 } as Record<RationLevel, number>)[effectiveRation];
  const varietyModifier = effectiveRation > 0 ? Math.max(0, Math.min(3, Math.trunc(state.foodTypes) - 1)) : 0;

  state.fear = calculateFearFactor(state.fearObjects, state.population);
  const {bonus:beerBonus,consumed:beerConsumed}=serveBeer(state,true);

  const religionPassive = passiveReligion(state);
  const religionBlessing = Math.round(Math.max(0, Math.min(1, state.blessedShare)) * 8);
  const fearModifier = Math.max(-5, Math.min(5, Math.trunc(state.fear)));
  const isBribe = !state.keepLost && state.tax.startsWith("bribe-");
  const bribeCost = isBribe && state.bribeCostPerVillager !== null
    ? state.population * Math.max(0, state.bribeCostPerVillager) : 0;
  const bribePaid = isBribe && state.bribeCostPerVillager !== null && state.gold >= bribeCost;
  const bribeBonus = bribePaid ? tax.popularity : 0;
  const taxModifier = state.keepLost ? 0 : isBribe ? bribeBonus : tax.popularity;
  const taxes = state.keepLost || isBribe ? 0 : state.population * tax.goldPerVillager;
  const modifiers: PopularityModifiers = {
    ration: rationModifier, variety: varietyModifier, tax: taxModifier, beer: beerBonus,
    religionPassive, blessings: religionBlessing, fear: fearModifier,
    total: rationModifier + varietyModifier + taxModifier + beerBonus + religionPassive + religionBlessing + fearModifier
  };
  const popularityBefore = state.popularity;
  state.popularity = Math.max(0, Math.min(100, state.popularity + modifiers.total));
  state.gold = Math.max(0, state.gold + taxes - (bribePaid ? bribeCost : 0));

  let spawnedVillagers = 0;
  let leftVillagers = 0;
  const overcrowded = state.villagers.filter(v => v.status !== "leaving").length > state.housing;
  if ((overcrowded || state.popularity < 50) && state.population > 0) {
    if (startVillagerDeparture(state)) {
      leftVillagers = 1;
      messages.push(overcrowded ? "Brak wolnych mieszkań. Jeden mieszkaniec opuszcza zamek." : "Popularność spadła poniżej 50 — mieszkaniec opuszcza zamek, a jego miejsce pracy zostaje zwolnione.");
    }
  }
  if (state.keepLost) messages.push("Bez donżonu nie pobierasz podatków ani nie przyjmujesz nowych mieszkańców.");
  if (!state.keepLost && state.popularity >= 50 && state.population < state.housing && state.unemployed < CAMPFIRE_IDLE_LIMIT) {
    messages.push("Ognisko przyciąga nowych mieszkańców. Tempo przyrostu zależy od popularności.");
  }
  if (isBribe && state.bribeCostPerVillager === null) messages.push("Koszt łapówki nie jest określony — jej bonus nie został naliczony.");
  else if (isBribe && !bribePaid) messages.push("Brak złota na łapówkę — bonus popularności nie został naliczony.");
  if (state.food <= 0) messages.push("Spichlerz jest pusty. Racje żywnościowe spadły do zera.");
  if (state.unemployed >= CAMPFIRE_IDLE_LIMIT) messages.push("Ognisko osiągnęło limit 24 bezrobotnych chłopów.");
  if (popularityBefore >= 50 && state.popularity < 50) messages.push("Popularność spadła poniżej progu 50 — przyrost ludności zatrzymuje się.");

  syncPopulationCounters(state);
  state.month += 1;
  return {
    month: state.month, foodConsumed, beerConsumed, taxes, bribeCost: bribePaid ? bribeCost : 0,
    popularityChange: modifiers.total, spawnedVillagers, leftVillagers, messages, modifiers,
    unemployed: state.unemployed, population: state.population
  };
}

export function advanceSimulation(state: SimulationState, realDeltaSeconds: number): MonthlyReport[] {
  const scaledDelta = (Number.isFinite(realDeltaSeconds) ? Math.max(0,realDeltaSeconds) : 0) * (state.speed/40);
  const elapsed=state.elapsedSeconds+scaledDelta,monthProgress=state.monthProgress+scaledDelta;
  if(monthProgress<MONTH_LENGTH_SECONDS){
    let idle=0,eligible=0,blessed=0,departureDue=false;
    for(const villager of state.villagers){
      if(villager.status==="leaving"){
        departureDue ||= !!villager.departed||elapsed-(villager.departureStartedAt??elapsed)>=60;
        continue;
      }
      if(villager.status==="idle")idle++;
      eligible++;
      if(villager.blessedUntil>elapsed)blessed++;
    }
    const recruitmentStopped=state.keepLost||state.popularity<50;
    const canArrive=!recruitmentStopped&&state.villagers.length<state.housing&&idle<CAMPFIRE_IDLE_LIMIT;
    const spawnProgress=recruitmentStopped?0:state.spawnProgress+(canArrive?scaledDelta/MONTH_LENGTH_SECONDS*(state.popularity/100):0);
    if(!departureDue&&(!canArrive||spawnProgress<1)){
      // Only a clock and derived counters change on ordinary ticks. Keep
      // spawning, departures and month settlement in the existing Rust path.
      state.elapsedSeconds=elapsed;
      state.monthProgress=monthProgress;
      state.spawnProgress=spawnProgress;
      state.blessedShare=eligible?blessed/eligible:0;
      syncPopulationCounters(state);
      return [];
    }
  }
  const previousNextId=state.nextVillagerId;
  const rustValue = updateFromRust<MonthlyReport[]>("advance_simulation", state, { deltaSeconds: realDeltaSeconds });
  if (rustValue !== null) {relocateRustSpawns(state,previousNextId);return rustValue;}
  advancePopulation(state, scaledDelta);
  state.monthProgress += scaledDelta;
  const reports: MonthlyReport[] = [];
  while (state.monthProgress >= MONTH_LENGTH_SECONDS) {
    state.monthProgress -= MONTH_LENGTH_SECONDS;
    const report = settleMonth(state);
    state.monthlyHistory.push(report);
    if (state.monthlyHistory.length > 12) state.monthlyHistory.splice(0, state.monthlyHistory.length - 12);
    reports.push(report);
  }
  return reports;
}

export function setGameSpeed(state: SimulationState, next: number): number {
  const rustValue = updateFromRust<number>("set_game_speed", state, { next });
  if (rustValue !== null) return rustValue;
  state.speed = Math.max(MIN_GAME_SPEED, Math.min(MAX_GAME_SPEED, Math.round(next)));
  return state.speed;
}
/** Same economy state, configured for an additional human or AI faction. */
export function createFactionSimulation(origin:{x:number;y:number},population:number,housing:number,gold:number,storages:StorageBuilding[]):SimulationState{
 const state=createSimulation();
 factionCampfires.set(state,{...origin});
 state.gold=gold;state.housing=housing;state.worksites=[];state.fearObjects=[];
 state.villagers=Array.from({length:population},(_,i)=>{
  const p=campfireIdlePosition(i,origin);
  return {...makeVillager("villager-"+(i+1),i),...p};
 });
 state.nextVillagerId=population+1;state.logistics={storages:structuredClone(storages)};
 syncPopulationCounters(state);syncResourceCounters(state);
 return state;
}
