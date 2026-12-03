import {stockpileBayCenter} from "./storage-layout.ts";
import { activeMap } from "../maps/active-map.ts";
/** Physical storage, resource accounting, recipes and market for DOMINIUM. */
import { marketQuote, RESOURCE_DEFINITIONS, type ResourceId, type StorageType } from "./economy-rules.ts";
export * from "./economy-rules.ts";
export type CargoBatch = readonly { resource: ResourceId; amount: number }[];
export interface StorageReservation {
  direction: "input" | "output";
  items: CargoBatch;
}
export interface StorageBuilding {
  id: string;
  type: StorageType;
  x: number;
  y: number;
  capacitySlots: number;
  moduleCount: number;
  inventory: Partial<Record<ResourceId, number>>;
  reservations?: Record<string, StorageReservation>;
  /** v2 uses Crusader-style capacity. Missing version retains old saves. */
  layoutVersion?:2;
  modules?:StorageModule[];
  /** Stable physical stack addresses, reconstructed from inventory when absent. */
  slotOrder?:Record<string,ResourceId>;
}

export interface StorageModule {
 id:string;x:number;y:number;width:number;height:number;capacity:number;
}
export interface StorageStack {moduleId:string;slot:number;resource:ResourceId;amount:number;maximum:number;x:number;y:number}
export const STORAGE_CAPACITY_V2:Record<StorageType,number>={stockpile:4,granary:250,armory:50};
export const STORAGE_STACK_V2:Partial<Record<ResourceId,number>>={wood:48,stone:48,iron:48,wheat:32,flour:32,hops:16,beer:16,pitch:16};
export function storageStackSize(storage:Pick<StorageBuilding,"layoutVersion">,resource:ResourceId):number{
 return storage.layoutVersion===2?STORAGE_STACK_V2[resource]??1:RESOURCE_DEFINITIONS[resource].stackSize;
}
export function storageModuleCapacity(type:StorageType):number{return STORAGE_CAPACITY_V2[type];}
export function storageBuildCost(type:StorageType):{wood:number;stone:number;gold:number}{return {wood:type==="stockpile"?0:5,stone:0,gold:0};}
export interface LogisticsState {
  storages: StorageBuilding[];
  foodDisabled?:ResourceId[];
}

/** Static hunting spots placed on walkable forest cells of the current map. */
export const HUNTING_NODES = [
  { x: 887.5, y: 509.5 }, { x: 1862.5, y: 934.5 },
  { x: 1187.5, y: 1159.5 }, { x: 912.5, y: 534.5 }
] as const;

export const DEFAULT_STORAGE_CAPACITY = 100;
export const STORAGE_MODULE_CAPACITY = 25;
export const STORAGE_MODULE_COST = { wood: 40, stone: 15 };

export function createInitialLogistics(): LogisticsState {
  return {
    storages: [
      {
        id: "stockpile", type: "stockpile", x: activeMap.start.stockpile.x+(activeMap.id===1?12.5:0), y: activeMap.start.stockpile.y+(activeMap.id===1?12.5:0),
        capacitySlots: DEFAULT_STORAGE_CAPACITY, moduleCount: 0,
        inventory: { wood: 340, stone: 210 }
      },
      {
        id: "storehouse", type: "granary", ...activeMap.start.storehouse,
        capacitySlots: DEFAULT_STORAGE_CAPACITY, moduleCount: 0,
        inventory: { apples: 860 }
      }
    ]
  };
}

function inventorySlots(storage:StorageBuilding,inventory: StorageBuilding["inventory"]): number {
  if(storage.layoutVersion===2&&storage.type!=="stockpile")return Object.values(inventory).reduce((sum,n)=>sum+Math.max(0,n??0),0);
  return (Object.entries(inventory) as [ResourceId, number][])
    .reduce((sum, [resource, amount]) => {
      if (!(amount > 0)) return sum;
      const stackSize = storageStackSize(storage,resource);
      return sum + Math.ceil(amount / stackSize);
    }, 0);
}

export function storageUsedSlots(storage: StorageBuilding): number {
  return inventorySlots(storage,storage.inventory);
}

function inventoryWithDeliveries(storage: StorageBuilding): StorageBuilding["inventory"] {
  const inventory = { ...storage.inventory };
  for (const reservation of Object.values(storage.reservations ?? {})) {
    if (reservation.direction !== "output") continue;
    for (const { resource, amount } of reservation.items) inventory[resource] = (inventory[resource] ?? 0) + amount;
  }
  return inventory;
}

export function storageCommittedSlots(storage: StorageBuilding): number {
  return storage.reservations ? inventorySlots(storage,inventoryWithDeliveries(storage)) : storageUsedSlots(storage);
}

export function storageFreeSlots(storage: StorageBuilding): number {
  return Math.max(0, storage.capacitySlots - storageCommittedSlots(storage));
}

export function canStoreResource(storage: StorageBuilding, resource: ResourceId, amount: number): boolean {
  if (RESOURCE_DEFINITIONS[resource].storage !== storage.type || !Number.isFinite(amount) || amount < 0) return false;
  const inventory = storage.reservations ? inventoryWithDeliveries(storage) : storage.inventory;
  if(storage.layoutVersion===2&&storage.type!=="stockpile")return inventorySlots(storage,inventory)+amount<=storage.capacitySlots+1e-8;
  const current = inventory[resource] ?? 0;
  const stackSize = storageStackSize(storage,resource);
  const usedBefore = inventorySlots(storage,inventory);
  const usedAfter = usedBefore - (current > 0 ? Math.ceil(current / stackSize) : 0) +
    Math.ceil((current + amount) / stackSize);
  return usedAfter <= storage.capacitySlots;
}

/** Deposits only what physically fits. The return value is the quantity actually stored. */
export function depositResource(storage: StorageBuilding, resource: ResourceId, amount: number): number {
  if (RESOURCE_DEFINITIONS[resource].storage !== storage.type || !Number.isFinite(amount) || amount <= 0) return 0;
  const current = storage.inventory[resource] ?? 0;
  const stackSize = storageStackSize(storage,resource);
  let accepted = amount;
  if(storage.layoutVersion===2&&storage.type!=="stockpile")accepted=Math.min(amount,Math.max(0,storage.capacitySlots-storageCommittedSlots(storage)));
  else if (!canStoreResource(storage, resource, amount)) {
    const committed = storage.reservations ? inventoryWithDeliveries(storage)[resource] ?? 0 : current;
    const currentSlots = Math.ceil(committed / stackSize);
    const freeSlots = Math.max(0, storage.capacitySlots - (storageCommittedSlots(storage) - currentSlots));
    const maxAmount = Math.max(0, freeSlots * stackSize - committed);
    accepted = Math.min(amount, maxAmount);
  }
  if (accepted > 0) storage.inventory[resource] = current + accepted;
  return accepted;
}

export function availableResource(storage: StorageBuilding, resource: ResourceId): number {
  let amount = storage.inventory[resource] ?? 0;
  for (const reservation of Object.values(storage.reservations ?? {})) {
    if (reservation.direction !== "input") continue;
    for (const item of reservation.items) if (item.resource === resource) amount -= item.amount;
  }
  return Math.max(0, amount);
}

export function withdrawResource(storage: StorageBuilding, resource: ResourceId, amount: number): number {
  if (RESOURCE_DEFINITIONS[resource].storage !== storage.type || !Number.isFinite(amount) || amount <= 0) return 0;
  const current = storage.inventory[resource] ?? 0;
  const taken = Math.min(availableResource(storage, resource), amount);
  if (taken <= 0) return 0;
  const remaining = current - taken;
  if (remaining <= 0.000001) delete storage.inventory[resource];
  else storage.inventory[resource] = remaining;
  return taken;
}

export function findStorage(
  logistics: LogisticsState,
  resource: ResourceId,
  origin?: { x: number; y: number }
): StorageBuilding | undefined {
  const candidates = logistics.storages.filter((storage) => storage.type === RESOURCE_DEFINITIONS[resource].storage);
  return candidates.sort((a, b) => origin
    ? Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y)
    : a.id.localeCompare(b.id))[0];
}

export function findStorageWithResource(
  logistics: LogisticsState,
  resource: ResourceId,
  amount: number,
  origin?: { x: number; y: number }
): StorageBuilding | undefined {
  return storagesWithResource(logistics,resource,amount,origin)[0];
}

export function storagesWithResource(
  logistics:LogisticsState,resource:ResourceId,amount:number,origin?:{x:number;y:number}
): StorageBuilding[] {
  return logistics.storages
    .filter((storage) => storage.type === RESOURCE_DEFINITIONS[resource].storage && availableResource(storage, resource) >= amount)
    .sort((a, b) => origin
      ? Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y) || a.id.localeCompare(b.id)
      : a.id.localeCompare(b.id));
}

export function findStorageWithRoom(
  logistics: LogisticsState,
  resource: ResourceId,
  amount: number,
  origin?: { x: number; y: number }
): StorageBuilding | undefined {
  return logistics.storages
    .filter((storage) => canStoreResource(storage, resource, amount))
    .sort((a, b) => {
      if (origin) return Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y);
      return a.id.localeCompare(b.id);
    })[0];
}

export function getResourceTotal(logistics: LogisticsState, resource: ResourceId): number {
  return logistics.storages.reduce((sum, storage) => sum + (storage.inventory[resource] ?? 0), 0);
}

export function getAvailableResourceTotal(logistics: LogisticsState, resource: ResourceId): number {
  return logistics.storages.reduce((sum, storage) => sum + availableResource(storage, resource), 0);
}

export function getFoodTotal(logistics: LogisticsState): number {
  return (["apples", "cheese", "meat", "bread"] as const)
    .reduce((sum, resource) => sum + getResourceTotal(logistics, resource), 0);
}

export function getFoodTypes(logistics: LogisticsState): number {
  return (["apples", "cheese", "meat", "bread"] as const)
    .filter((resource) => !logistics.foodDisabled?.includes(resource)&&getResourceTotal(logistics, resource) > 0).length;
}

export function consumeFood(logistics: LogisticsState, amount: number): number {
  let remaining = Math.max(0, amount);
  let consumed = 0;
  // The granary consumes existing food in a stable order; no food is generated by the monthly tick.
  for (const resource of ["bread", "cheese", "meat", "apples"] as const) {
    if(logistics.foodDisabled?.includes(resource))continue;
    for (const storage of logistics.storages.filter((candidate) => candidate.type === "granary")) {
      const taken = withdrawResource(storage, resource, remaining);
      consumed += taken;
      remaining -= taken;
      if (remaining <= 0.000001) return consumed;
    }
  }
  return consumed;
}

export function addStorage(logistics: LogisticsState, storage: StorageBuilding): boolean {
  if (logistics.storages.some((candidate) => candidate.id === storage.id) ||
      !Number.isInteger(storage.capacitySlots) || storage.capacitySlots < 1) return false;
  logistics.storages.push({ ...storage, moduleCount: 0, inventory: { ...storage.inventory } });
  return true;
}

export function removeStorage(logistics: LogisticsState, storageId: string): StorageBuilding | undefined {
  const index = logistics.storages.findIndex((storage) => storage.id === storageId);
  if (index < 0) return undefined;
  const [storage] = logistics.storages.splice(index, 1);
  return storage;
}

export function expandStorage(storage: StorageBuilding, extraSlots = STORAGE_MODULE_CAPACITY): boolean {
  if (!Number.isInteger(extraSlots) || extraSlots <= 0) return false;
  storage.capacitySlots += extraSlots;
  storage.moduleCount += 1;
  return true;
}

export function normalizeLogistics(value: unknown, fallback: LogisticsState): LogisticsState {
  if (!value || typeof value !== "object" || !Array.isArray((value as LogisticsState).storages)) {
    return structuredClone(fallback);
  }
  const storages = (value as LogisticsState).storages;
  const valid = storages.filter((storage): storage is StorageBuilding => {
    if (!storage || typeof storage !== "object") return false;
    const item = storage as StorageBuilding;
    return typeof item.id === "string" && ["stockpile", "granary", "armory"].includes(item.type) &&
      Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isInteger(item.capacitySlots) && item.capacitySlots >= 1 &&
      Number.isInteger(item.moduleCount) && item.moduleCount >= 0 && !!item.inventory && typeof item.inventory === "object";
  }).map((storage) => {
    const inventory: Partial<Record<ResourceId, number>> = {};
    for (const [resource, amount] of Object.entries(storage.inventory)) {
      if (resource in RESOURCE_DEFINITIONS && typeof amount === "number" && Number.isFinite(amount) && amount >= 0 &&
          RESOURCE_DEFINITIONS[resource as ResourceId].storage === storage.type) {
        inventory[resource as ResourceId] = amount;
      }
    }
    const normalized = { ...storage, inventory };
    // Reject malformed saves rather than silently overflowing physical capacity.
    if (storageUsedSlots(normalized) > normalized.capacitySlots) throw new Error("Storage capacity exceeded");
    return normalized;
  });
  if (!valid.some((storage) => storage.id === "stockpile" && storage.type === "stockpile") ||
      !valid.some((storage) => storage.id === "storehouse" && storage.type === "granary")) {
    throw new Error("Required starting storage missing");
  }
  return { storages: valid };
}

export type MarketResult = { ok: true; gold: number; quantity: number; message: string } | { ok: false; gold: number; quantity: 0; message: string };

export function tradeAtMarket(
  logistics: LogisticsState,
  gold: number,
  resource: ResourceId,
  quantity: number,
  direction: "buy" | "sell"
): MarketResult {
  const safeQuantity = Math.trunc(quantity);
  if (![1, 5].includes(safeQuantity)) return { ok: false, gold, quantity: 0, message: "Handel odbywa się w paczkach po 1 lub 5 sztuk." };
  const definition = RESOURCE_DEFINITIONS[resource];
  if (!definition || definition.buyPrice <= 0 || definition.sellPrice <= 0) {
    return { ok: false, gold, quantity: 0, message: "Tego towaru nie można handlować." };
  }
  const totalPrice = marketQuote(resource,safeQuantity,direction);
  if(totalPrice===undefined)return {ok:false,gold,quantity:0,message:"Nieprawidłowa transakcja."};
  if (direction === "buy") {
    if (gold < totalPrice) return { ok: false, gold, quantity: 0, message: "Za mało złota na zakup." };
    const storage = findStorageWithRoom(logistics, resource, safeQuantity);
    if (!storage) return { ok: false, gold, quantity: 0, message: "Brak wolnych pól we właściwym magazynie." };
    const stored = depositResource(storage, resource, safeQuantity);
    if (stored !== safeQuantity) return { ok: false, gold, quantity: 0, message: "Brak wolnych pól we właściwym magazynie." };
    return { ok: true, gold: gold - totalPrice, quantity: safeQuantity, message: "Kupiono " + safeQuantity + " · " + definition.name + "." };
  }
  const owned = getAvailableResourceTotal(logistics, resource);
  if (owned < safeQuantity) return { ok: false, gold, quantity: 0, message: "Brak wystarczającej ilości towaru w magazynie." };
  let remaining = safeQuantity;
  for (const storage of logistics.storages.filter((candidate) => candidate.type === definition.storage)) {
    remaining -= withdrawResource(storage, resource, remaining);
    if (remaining <= 0) break;
  }
  if (remaining > 0) return { ok: false, gold, quantity: 0, message: "Nie udało się pobrać całej partii towaru." };
  return { ok: true, gold: gold + totalPrice, quantity: safeQuantity, message: "Sprzedano " + safeQuantity + " · " + definition.name + "." };
}

export const MARKET_TARGET_MAX = 9999;
export type MarketThresholds = Partial<Record<ResourceId, { buy?: number; sell?: number }>>;

export function normalizeMarketThresholds(value: unknown): MarketThresholds {
  const thresholds: MarketThresholds = {};
  if (!value || typeof value !== "object") return thresholds;
  for (const [key, rule] of Object.entries(value)) {
    if (!Object.hasOwn(RESOURCE_DEFINITIONS, key) || !rule || typeof rule !== "object") continue;
    const resource = key as ResourceId;
    if (RESOURCE_DEFINITIONS[resource].buyPrice <= 0) continue;
    const valid = (target: unknown): target is number =>
      typeof target === "number" && Number.isInteger(target) && target >= 0 && target <= MARKET_TARGET_MAX;
    const buy = valid(rule.buy) && rule.buy > 0 ? rule.buy : undefined;
    const sell = valid(rule.sell) && (buy === undefined || rule.sell >= buy) ? rule.sell : undefined;
    if (buy !== undefined || sell !== undefined) thresholds[resource] = { buy, sell };
  }
  return thresholds;
}

export function runMarketOrders(logistics: LogisticsState, gold: number, thresholds: MarketThresholds): number {
  const resources = Object.keys(thresholds) as ResourceId[];
  // Sell first so that excess stock can fund this round's purchases.
  for (const direction of ["sell", "buy"] as const) {
    for (const resource of resources) {
      const target = thresholds[resource]?.[direction];
      if (target === undefined) continue;
      const stock = getResourceTotal(logistics, resource);
      const difference = direction === "buy" ? target - stock : stock - target;
      if (difference < 1) continue;
      const batch = difference >= 5 ? tradeAtMarket(logistics, gold, resource, 5, direction) : undefined;
      const result = batch?.ok ? batch : tradeAtMarket(logistics, gold, resource, 1, direction);
      gold = result.gold;
    }
  }
  return gold;
}

/** A mixed batch must fit in aggregate, not just each item in isolation. */
export function canStoreBatch(storage:StorageBuilding,batch:CargoBatch):boolean{
 const probe={...storage,inventory:inventoryWithDeliveries(storage),reservations:undefined};
 return batch.every(item=>depositResource(probe,item.resource,item.amount)+1e-8>=item.amount);
}
export function storagesForBatch(logistics:LogisticsState,batch:CargoBatch,origin:{x:number;y:number}):StorageBuilding[]{
 return logistics.storages.filter(s=>canStoreBatch(s,batch)).sort((a,b)=>Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y)||a.id.localeCompare(b.id));
}

export function reserveStorage(storage:StorageBuilding,workerId:string,direction:StorageReservation["direction"],items:CargoBatch):boolean {
 if(storage.reservations?.[workerId] || !items.length) return false;
 if(direction==="input"){
   const totals: StorageBuilding["inventory"] = {};
   for(const {resource,amount} of items) totals[resource]=(totals[resource]??0)+amount;
   if(Object.entries(totals).some(([resource,amount])=>availableResource(storage,resource as ResourceId)<amount)) return false;
 }else if(!canStoreBatch(storage,items)) return false;
 (storage.reservations??={})[workerId]={direction,items:items.map(item=>({...item}))};
 return true;
}

export function releaseStorageReservation(storage:StorageBuilding,workerId:string):StorageReservation|undefined {
 const reservation=storage.reservations?.[workerId];
 if(!reservation) return;
 delete storage.reservations![workerId];
 if(!Object.keys(storage.reservations!).length) delete storage.reservations;
 return reservation;
}

/** One shared deterministic packing of the authoritative inventory.
 * No second mutable balance: snapshots and workers read the same physical layout.
 * Stockpile uses 4 corner stacks. Other stores use one resource bay per kind
 * inside each module; count units for capacity, not decorative objects.
 */
export function storageStacks(storage:StorageBuilding,includeReserved=false):StorageStack[]{
 const modules=storage.modules?.length?storage.modules:[{id:storage.id,x:storage.x,y:storage.y,width:4,height:4,capacity:storage.capacitySlots}];
 const inventory=includeReserved?inventoryWithDeliveries(storage):storage.inventory;
 const result:StorageStack[]=[];
 if(storage.type==="stockpile"&&storage.layoutVersion===2){
  const positions=modules.flatMap(m=>Array.from({length:m.capacity},(_,slot)=>({moduleId:m.id,slot,x:m.x+stockpileBayCenter(m.width,m.height,slot).x,y:m.y+stockpileBayCenter(m.width,m.height,slot).y})));
  const remaining={...inventory},used=new Set<string>();
  const address=(p:{moduleId:string;slot:number})=>p.moduleId+":"+p.slot;
  const place=(p:typeof positions[number],resource:ResourceId)=>{
   const max=storageStackSize(storage,resource),amount=Math.min(max,remaining[resource]??0);
   if(amount<=1e-8)return;
   remaining[resource]=(remaining[resource]??0)-amount;used.add(address(p));result.push({...p,resource,amount,maximum:max});
  };
  for(const p of positions){const r=storage.slotOrder?.[address(p)];if(r&&RESOURCE_DEFINITIONS[r]?.storage==="stockpile")place(p,r);}
  let i=0;
  for(const resource of Object.keys(RESOURCE_DEFINITIONS) as ResourceId[]){
   if(RESOURCE_DEFINITIONS[resource].storage!==storage.type)continue;
   while((remaining[resource]??0)>1e-8){
    while(i<positions.length&&used.has(address(positions[i]!)))i++;
    const p=positions[i++];if(!p)break;place(p,resource);
   }
  }
  return result.sort((a,b)=>a.moduleId.localeCompare(b.moduleId)||a.slot-b.slot);
 }
 let mi=0,used=0;
 for(const resource of Object.keys(RESOURCE_DEFINITIONS) as ResourceId[]){
  let amount=inventory[resource]??0;if(amount<=1e-8||RESOURCE_DEFINITIONS[resource].storage!==storage.type)continue;
  const max=storageStackSize(storage,resource);
  while(amount>1e-8&&mi<modules.length){
   const m=modules[mi]!;if(used>=m.capacity){mi++;used=0;continue;}
    // One visible bay per resource; old saves can have more than four stacks
    // per module, so draw a scaled aggregate rather than deleting their stock.
    const cells=Math.min(m.capacity-used,storage.layoutVersion===2?amount:Math.ceil(amount/max)),n=Math.min(amount,cells*max);
    const kinds=(Object.keys(RESOURCE_DEFINITIONS) as ResourceId[]).filter(r=>RESOURCE_DEFINITIONS[r].storage===storage.type);
    const slot=kinds.indexOf(resource),cols=Math.ceil(Math.sqrt(kinds.length)),rows=Math.ceil(kinds.length/cols);
    const x=m.x+((slot%cols+.5)/cols-.5)*m.width*25*.74,y=m.y+((Math.floor(slot/cols)+.5)/rows-.5)*m.height*25*.74;
    result.push({moduleId:m.id,slot,resource,amount:n,maximum:m.capacity*max,x,y});used+=cells;amount-=n;
  }
 }
 return result;
}

export function reconcileStorageSlots(storage:StorageBuilding):void{
 if(storage.layoutVersion!==2||storage.type!=="stockpile")return;
 storage.slotOrder=Object.fromEntries(storageStacks(storage).map(s=>[s.moduleId+":"+s.slot,s.resource]));
}

/** A single physical transfer leg. The same packing order is used when the
 * inventory changes; subsequent legs are recalculated after every delivery.
 */
export function storageTransferLeg(storage:StorageBuilding,workerId:string):{stack:StorageStack;amount:number}|undefined{
 const reservation=storage.reservations?.[workerId];if(!reservation||storage.layoutVersion!==2)return;
 const actual=storageStacks(storage);
 const index=new Map((storage.modules??[]).map((m,i)=>[m.id,i]));
 const order=(a:StorageStack,b:StorageStack)=>(index.get(a.moduleId)??0)-(index.get(b.moduleId)??0)||a.slot-b.slot;
 const resource=reservation.items[0]?.resource;if(!resource)return;
 const wanted=reservation.items.filter(i=>i.resource===resource).reduce((n,i)=>n+i.amount,0);
 if(reservation.direction==="input"){
  const stack=actual.filter(s=>s.resource===resource).sort(order).at(-1);
  if(stack)return {stack,amount:Math.min(stack.amount,wanted)};
 }else{
  const planned=storageStacks({...storage,reservations:{[workerId]:{direction:"output",items:[{resource,amount:wanted}]}}},true).filter(s=>s.resource===resource).sort(order);
  for(const stack of planned){
   const previous=actual.find(s=>s.resource===resource&&s.moduleId===stack.moduleId&&s.slot===stack.slot)?.amount??0;
   const amount=Math.min(wanted,stack.amount-previous);
   if(amount>1e-8)return {stack,amount};
  }
 }
}
