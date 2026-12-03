import {stockpileBayAt} from "./storage-layout.ts";
import type {GameEntity} from "./world.ts";
import {specialSpec} from "./special-buildings.ts";
import {fireCells,type FireSystemState} from "./fire-system.ts";
import {type WorldGrid,worldToCell,worldPositionForCell,tileAt} from "./grid.ts";
import {repairInvalidPosition,routeToExact,routeToAny,installRoute,advanceUnitRoute} from "./movement.ts";
import {canStoreBatch,releaseStorageReservation,reserveStorage,storagesForBatch,storagesWithResource,storageStacks,storageTransferLeg,reconcileStorageSlots,type StorageBuilding} from "./logistics.ts";
import {collectProductionOutput,advanceProduction,storeResource,pickupProductionInput,completeProductionInputDelivery,assignAvailableWorkers,campfireIdlePosition,simulationCampfire,worksiteInput,loseVillager,RELIGIOUS_SERVICE,VILLAGER_MOVE_SPEED,VILLAGER_HEALTH,type GatheringWork,type SimulationState,type Villager} from "./simulation.ts";

/** Actual civilian simulation extracted from the original single-player ticker.
 * The renderer and network transport do not participate in work, routing or resource delivery.
 */
/** Concrete stack access and doorway points for all attached modules. */
export function storageAccessPoints(grid:WorldGrid,storage:StorageBuilding,workerId:string,origin:{x:number;y:number}):{x:number;y:number}[]{
 const reservation=storage.reservations?.[workerId],resources=new Set(reservation?.items.map(i=>i.resource)??[]);
 const modules=storage.modules??[];
 const actual=storageStacks(storage),leg=storageTransferLeg(storage,workerId),stacks=leg?[leg.stack]:actual;
 const candidates:{x:number;y:number}[]=[],seen=new Set<string>();
 const add=(col:number,row:number)=>{const t=tileAt(grid,col,row),k=col+":"+row;if(t?.walkable&&!seen.has(k)){seen.add(k);candidates.push(worldPositionForCell(grid,col,row)!);}};
 if(storage.type==="stockpile"){
  for(const stack of stacks.filter(s=>!resources.size||resources.has(s.resource))){
   const m=modules.find(m=>m.id===stack.moduleId);if(!m)continue;
   const col=Math.round(m.x/grid.tileWidth-m.width/2),row=Math.round(m.y/grid.tileHeight-m.height/2);
   for(let y=0;y<m.height;y++)for(let x=0;x<m.width;x++){
    if(stockpileBayAt(m.width,m.height,x,y)!==stack.slot)continue;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const c=tileAt(grid,col+x+dx!,row+y+dy!);if(c?.structureId===stack.moduleId)add(c.col,c.row);}
   }
  }
  // Before an alternative reservation exists, test free modules as well.
  if(!reservation)for(const m of modules){const col=Math.round(m.x/grid.tileWidth-m.width/2),row=Math.round(m.y/grid.tileHeight-m.height/2);for(let y=0;y<m.height;y++)for(let x=0;x<m.width;x++)if(tileAt(grid,col+x,row+y)?.structureId===m.id)add(col+x,row+y);}
 }else{
  const ids=new Set(stacks.filter(s=>!resources.size||resources.has(s.resource)).map(s=>s.moduleId));
  for(const m of modules){if(ids.size&&!ids.has(m.id))continue;const col=Math.round(m.x/grid.tileWidth-m.width/2),row=Math.round(m.y/grid.tileHeight-m.height/2);
   for(const offset of [Math.floor((m.width-1)/2),Math.floor(m.width/2)])add(col+offset,row+m.height);
  }
 }
 return candidates.sort((a,b)=>Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y)||a.y-b.y||a.x-b.x);
}
function routeVillagerTo(grid:WorldGrid,villager: Villager, target: { x: number; y: number }): boolean {
  if (!repairInvalidPosition(grid, villager)) return false;
  const tile=worldToCell(grid,target);if(!tile)return false;
  let route: {x:number;y:number}[]|null=null;
  if("inventory" in target&&(target as StorageBuilding).layoutVersion===2){
    const storage=target as StorageBuilding,points=storageAccessPoints(grid,storage,villager.id,villager);
    if(points.length)route=routeToAny(grid,villager,points);
    if(!route)return false;
  }else if(tile.structureId&&!tile.walkable){
    const candidates:{x:number;y:number}[]=[];
    for(let row=tile.row-6;row<=tile.row+6;row++)for(let col=tile.col-6;col<=tile.col+6;col++){
      if(!tileAt(grid,col,row)?.walkable||![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>tileAt(grid,col+dx!,row+dy!)?.structureId===tile.structureId))continue;
      candidates.push(worldPositionForCell(grid,col,row)!);
    }
    candidates.sort((a,b)=>Math.hypot(a.x-villager.x,a.y-villager.y)-Math.hypot(b.x-villager.x,b.y-villager.y));
    route=routeToAny(grid,villager,candidates);
  }else route=routeToExact(grid,villager,target);
  if (!route) return false;
  installRoute(villager, route.length ? route : [{x:villager.x,y:villager.y}]);
  return true;
}

/** Free standing places around the fire, never on its four tiles or the door
 * approach. Prefer the immediate perimeter, then expand to nearby free ground. */
export function campfireResidentSlots(grid:WorldGrid,simulation:SimulationState,villager:Villager,entities:readonly GameEntity[]=[],ignore:ReadonlySet<string>=new Set()):{x:number;y:number}[]{
  const origin=simulationCampfire(simulation),fire=worldToCell(grid,origin);
  if(!fire?.campfireOwner)return [];
  const left=Math.round(origin.x/grid.tileWidth)-1,top=Math.round(origin.y/grid.tileHeight)-1;
  const key=(p:{x:number;y:number})=>Math.floor(p.x/grid.tileWidth)+":"+Math.floor(p.y/grid.tileHeight);
  const used=new Set<string>();
  const occupiedAngles:number[]=[];
  const angle=(p:{x:number;y:number})=>Math.atan2(p.y-origin.y,p.x-origin.x);
  const remember=(p:{x:number;y:number})=>{if(Math.max(Math.abs(p.x-origin.x)/grid.tileWidth,Math.abs(p.y-origin.y)/grid.tileHeight)<=2.5)occupiedAngles.push(angle(p));};
  for(const other of simulation.villagers){
    if(other===villager||ignore.has(other.id)||other.departed)continue;
    used.add(key(other));
    if(other.status==="idle")remember(other);
    if(other.status==="returning-to-campfire"){
      const dest=other.movementQueue.at(-1)??other.moveTarget;if(dest){used.add(key(dest));remember(dest);}
    }
  }
  for(const unit of entities)if(unit.kind==="unit"&&unit.health>0&&!unit.garrisonId)used.add(key(unit));
  const slots:{x:number;y:number}[]=[];
  for(let r=1;r<=6;r++){
    const ring:{x:number;y:number}[]=[];
    for(let row=top-r;row<=top+1+r;row++)for(let col=left-r;col<=left+1+r;col++){
      if(row!==top-r&&row!==top+1+r&&col!==left-r&&col!==left+1+r)continue;
      const t=tileAt(grid,col,row);
      if(!t?.walkable||t.structureId||t.fortificationId||t.campfireOwner||t.keepEntranceId||used.has(col+":"+row))continue;
      // All sides are eligible, including the two corners facing the keep.
      // The marked entrance corridor itself remains unoccupied.
      ring.push(worldPositionForCell(grid,col,row)!);
    }
    const separation=(p:{x:number;y:number})=>occupiedAngles.length?Math.min(...occupiedAngles.map(a=>Math.acos(Math.max(-1,Math.min(1,Math.cos(angle(p)-a)))))):Math.PI;
    ring.sort((a,b)=>separation(b)-separation(a)||angle(a)-angle(b));
    slots.push(...ring);
  }
  return slots;
}
export function arrangeCampfireResidents(simulation:SimulationState,grid:WorldGrid,entities:readonly GameEntity[]=[],predicate:(v:Villager)=>boolean=()=>true):void{
  const selected=simulation.villagers.filter(predicate),pending=new Set(selected.map(v=>v.id));
  for(const villager of selected){
    const target=campfireResidentSlots(grid,simulation,villager,entities,pending)[0];
    pending.delete(villager.id);
    if(!target)continue;
    villager.x=target.x;villager.y=target.y;
    villager.moveTarget=undefined;villager.movementQueue=[];
  }
}

function routeVillagerOut(grid:WorldGrid,villager: Villager): boolean {
  const current = worldToCell(grid, villager);
  if (!current) return false;
  const edgeTiles=[];
  for(let col=0;col<grid.columns;col++)for(const row of [0,grid.rows-1]){const tile=tileAt(grid,col,row);if(tile?.walkable)edgeTiles.push(tile);}
  for(let row=1;row<grid.rows-1;row++)for(const col of [0,grid.columns-1]){const tile=tileAt(grid,col,row);if(tile?.walkable)edgeTiles.push(tile);}

  edgeTiles.sort((left, right) =>
    (Math.abs(left.col - current.col) + Math.abs(left.row - current.row)) -
    (Math.abs(right.col - current.col) + Math.abs(right.row - current.row))
  );
  const exits=edgeTiles.slice(0,12).map(tile=>worldPositionForCell(grid,tile.col,tile.row)!);
  const route=routeToAny(grid,villager,exits);if(!route)return false;
  installRoute(villager,route.length?route:[{x:villager.x,y:villager.y}]);return true;
}

function advanceVillagerRoute(grid:WorldGrid,villager: Villager, gameDelta: number,now:number): boolean {
  if (!villager.moveTarget) return false;
  const mobility=(villager.illUntil??0)>now?0.75:1;
  const result = advanceUnitRoute(grid, villager, VILLAGER_MOVE_SPEED * gameDelta * mobility);
  if (result === "blocked") {
    const destination = villager.movementQueue.at(-1) ?? villager.moveTarget;
    if (destination && routeVillagerTo(grid,villager, destination)) return false;
    villager.moveTarget = undefined;
    villager.movementQueue = [];
    villager.routeRetryAt=now+1.5;
    return false;
  }
  return !villager.moveTarget && villager.movementQueue.length === 0;
}

export function advanceCivilianWorld(simulation:SimulationState,grid:WorldGrid,gameDelta:number,services?:{team:GameEntity["team"];entities:readonly GameEntity[];fireSystem:FireSystemState;gathering?:GatheringWork}):void{
  if(gameDelta>0&&services?.fireSystem.cells.size){
    const dead:string[]=[];
    for(const villager of simulation.villagers){
      const tile=worldToCell(grid,villager),fire=tile&&services.fireSystem.cells.get(tile.col+","+tile.row);
      if(!fire)continue;
      villager.health=(villager.health??VILLAGER_HEALTH)-gameDelta*fire.intensity*.25;
      if(villager.health<=0)dead.push(villager.id);
    }
    for(const id of dead)loseVillager(simulation,id);
  }
  if (gameDelta > 0) advanceProduction(simulation, gameDelta, services?.gathering);
  const sites=new Map(simulation.worksites.map(site=>[site.id,site])),stores=new Map(simulation.logistics.storages.map(storage=>[storage.id,storage]));
  const getWorksite = (villager: Villager) => sites.get(villager.returnWorksiteId??villager.worksiteId??"");
  const getStorage = (storageId: string | undefined) => stores.get(storageId??"");
  const sendWorkerBack = (villager: Villager): void => {
    const storage = getStorage(villager.targetStorageId);
    if(storage)releaseStorageReservation(storage,villager.id);
    villager.targetStorageId=undefined;
    villager.logisticsTask=undefined;
    const home=sites.get(villager.worksiteId??"");
    villager.serviceTarget=undefined;
    if(home&&home.enabled!==false){villager.returnWorksiteId=home.id;villager.status="returning-to-work";villager.gatherReady=false;}
    else{villager.status="returning-to-campfire";villager.worksiteId=undefined;villager.returnWorksiteId=undefined;villager.role="laborer";}
    villager.moveTarget = undefined;
    villager.movementQueue = [];
  };
  const deliverCargo = (villager: Villager): boolean => {
    const storage = getStorage(villager.targetStorageId);
    if (!storage || !villager.cargo?.length) return false;
    if(storage.layoutVersion===2){
      const leg=storageTransferLeg(storage,villager.id);
      if(!leg||!storageAccessPoints(grid,storage,villager.id,villager).some(p=>Math.hypot(p.x-villager.x,p.y-villager.y)<.01))return false;
      releaseStorageReservation(storage,villager.id);
      const resource=leg.stack.resource,stored=storeResource(simulation,storage.id,resource,leg.amount);
      reconcileStorageSlots(storage);
      let left=stored;
      const remaining=villager.cargo.flatMap(item=>{if(item.resource!==resource)return [item];const taken=Math.min(left,item.amount);left-=taken;return item.amount-taken>1e-8?[{resource,amount:item.amount-taken}]:[];});
      if(remaining.length){
        villager.cargo=remaining;
        if(!reserveStorage(storage,villager.id,"output",remaining)){villager.targetStorageId=undefined;villager.status="waiting-for-route";}
        else villager.status="hauling-output";
        villager.moveTarget=undefined;villager.movementQueue=[];
        return false;
      }
      villager.cargo=undefined;sendWorkerBack(villager);return true;
    }
    releaseStorageReservation(storage,villager.id);
    if(!canStoreBatch(storage,villager.cargo)){
      villager.targetStorageId=undefined;
      villager.status="waiting-for-route";
      return false;
    }
    const remaining=[];
    for (const item of villager.cargo) {
      const stored=storeResource(simulation, storage.id, item.resource, item.amount);
      if(stored+1e-8<item.amount)remaining.push({resource:item.resource,amount:item.amount-stored});
    }
    if(remaining.length){
      villager.cargo=remaining;villager.targetStorageId=undefined;villager.status="waiting-for-route";
      return false;
    }
    villager.cargo = undefined;
    villager.logisticsTask = undefined;
    villager.targetStorageId = undefined;
    sendWorkerBack(villager);
    return true;
  };

  // Deterministic staggered retries avoid repeated A* searches on sealed castles.
  const defer=(v:Villager)=>{v.routeRetryAt=simulation.elapsedSeconds+1.5+(Number(v.id.match(/\d+$/)?.[0]??0)%7)*.1;};
  const waiting=(v:Villager)=>!v.moveTarget&&(v.routeRetryAt??0)>simulation.elapsedSeconds;
  let returnedToCampfire = false;
  for (const villager of simulation.villagers) {
    // Building destruction can invalidate either leg of a physical delivery.
    // Never discard cargo or recreate it from a stale production buffer.
    const activeSite=getWorksite(villager);
    const lostSite=!!(villager.returnWorksiteId||villager.worksiteId)&&(!activeSite||activeSite.enabled===false);
    const destinationStorage=getStorage(villager.targetStorageId);
    const lostStorage=!!villager.targetStorageId&&(!destinationStorage||
      villager.logisticsTask==="deliver-output"&&!destinationStorage.reservations?.[villager.id]&&
      !!villager.cargo?.length&&!canStoreBatch(destinationStorage,villager.cargo));
    const orphanCargo=villager.status!=="leaving"&&!!villager.cargo?.length&&(lostSite||lostStorage||!villager.worksiteId);
    if(orphanCargo){
      if(lostSite||!villager.worksiteId){if(!(sites.has(villager.worksiteId??"")&&sites.get(villager.worksiteId??"")?.enabled!==false)){villager.worksiteId=undefined;villager.role="laborer";}villager.returnWorksiteId=undefined;}
      const current=getStorage(villager.targetStorageId);
      if(lostStorage||villager.logisticsTask!=="deliver-output"||!["hauling-output","waiting-at-storage","waiting-for-route"].includes(villager.status)){
        if(current)releaseStorageReservation(current,villager.id);
        villager.targetStorageId=undefined;villager.logisticsTask="deliver-output";villager.moveTarget=undefined;villager.movementQueue=[];
        villager.status="waiting-for-route";
      }
    }else if(villager.status!=="leaving"&&!villager.cargo?.length&&(lostStorage||lostSite)){
      villager.targetStorageId=undefined;villager.logisticsTask=undefined;
      if(lostSite){if(!(sites.has(villager.worksiteId??"")&&sites.get(villager.worksiteId??"")?.enabled!==false))villager.worksiteId=undefined;villager.returnWorksiteId=undefined;}
      sendWorkerBack(villager);
    }
    if(waiting(villager))continue;
    if(villager.status==="collecting-output"&&!villager.moveTarget){const site=getWorksite(villager);if(!site||!routeVillagerTo(grid,villager,site)){if(site)site.waitingReason="Wół nie ma drogi do kamieniołomu";sendWorkerBack(villager);defer(villager);}}
    if(villager.status==="gathering"&&!villager.moveTarget){const site=getWorksite(villager);if(!site||site.sourceX===undefined||site.sourceY===undefined||!routeVillagerTo(grid,villager,{x:site.sourceX,y:site.sourceY})){if(site)site.waitingReason="Brak drogi do źródła";sendWorkerBack(villager);defer(villager);}}
    if (villager.status === "walking-to-work" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const target = { x: villager.targetX ?? villager.x, y: villager.targetY ?? villager.y };
      if (!routeVillagerTo(grid,villager, target)) {
        const site=getWorksite(villager);
        if(site){villager.returnWorksiteId=site.id;villager.status="waiting-for-route";site.waitingReason="Brak dostępnej drogi";}
        else sendWorkerBack(villager);
        defer(villager);
      }
    }
    if (["fetching-input", "hauling-output", "waiting-for-route"].includes(villager.status) &&
        !villager.moveTarget && villager.movementQueue.length === 0) {
      const returning = villager.status === "waiting-for-route" && !!villager.returnWorksiteId && !villager.targetStorageId && villager.logisticsTask!=="deliver-output";
      let destination = returning ? getWorksite(villager) : getStorage(villager.targetStorageId);
      if(villager.logisticsTask==="deliver-output"&&villager.cargo?.length){
        const previous=getStorage(villager.targetStorageId);
        if(previous?.reservations?.[villager.id]&&routeVillagerTo(grid,villager,previous)){
          villager.status="hauling-output";
        }else{
          if(previous)releaseStorageReservation(previous,villager.id);
          const candidates=storagesForBatch(simulation.logistics,villager.cargo,villager).filter(store=>store!==previous);
          if(previous&&canStoreBatch(previous,villager.cargo))candidates.push(previous);
          const storage=candidates.find(store=>{if(!reserveStorage(store,villager.id,"output",villager.cargo!))return false;if(routeVillagerTo(grid,villager,store))return true;releaseStorageReservation(store,villager.id);return false;});
          if(storage){
            villager.targetStorageId=storage.id;villager.status="hauling-output";
          }else{
            villager.targetStorageId=undefined;villager.status="waiting-for-route";defer(villager);
          }
        }
        destination=undefined;
      }else if(villager.logisticsTask==="fetch-input"&&!returning){
        const previous=getStorage(villager.targetStorageId),input=worksiteInput(getWorksite(villager));
        if(previous?.reservations?.[villager.id]&&routeVillagerTo(grid,villager,previous)){
          villager.status="fetching-input";
        }else{
          if(previous)releaseStorageReservation(previous,villager.id);
          const storage=input&&storagesWithResource(simulation.logistics,input.resource,input.amount,villager)
            .find(store=>{if(!reserveStorage(store,villager.id,"input",[input]))return false;if(routeVillagerTo(grid,villager,store))return true;releaseStorageReservation(store,villager.id);return false;});
          if(storage&&input){
            villager.targetStorageId=storage.id;villager.status="fetching-input";
          }else{
            sendWorkerBack(villager);
            defer(villager);
          }
        }
        destination=undefined;
      }
      if (destination) {
        const routed = routeVillagerTo(grid,villager, destination);
        if (routed) villager.status = returning ? "returning-to-work" : villager.logisticsTask === "fetch-input" ? "fetching-input" : "hauling-output";
        else {villager.status = "waiting-for-route";defer(villager);}
      } else if((villager.status==="fetching-input"||villager.status==="hauling-output")&&!villager.moveTarget) {
        villager.status = "waiting-for-route";defer(villager);
      }
    }
    if (villager.status === "waiting-at-storage") {
      if(getStorage(villager.targetStorageId)?.layoutVersion===2){villager.status=villager.logisticsTask==="fetch-input"?"fetching-input":"hauling-output";villager.moveTarget=undefined;villager.movementQueue=[];}
      else if (villager.logisticsTask === "fetch-input" && !villager.cargo) pickupProductionInput(simulation, villager.id);
      else deliverCargo(villager);
    }
    if (villager.status === "returning-to-work" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const site = getWorksite(villager);
      if (site && !routeVillagerTo(grid,villager, site)) {
        villager.status = "waiting-for-route";
        site.waitingReason = "Pracownik nie ma drożnej trasy powrotnej";defer(villager);
      }
    }
    if (villager.status === "returning-to-campfire" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const slots=campfireResidentSlots(grid,simulation,villager,services?.entities);
      if(worldToCell(grid,simulationCampfire(simulation))?.campfireOwner){
        const route=routeToAny(grid,villager,slots);
        if(route)installRoute(villager,route.length?route:[{x:villager.x,y:villager.y}]);else defer(villager);
      }else if(!routeVillagerTo(grid,villager, simulationCampfire(simulation)))defer(villager);
    }
    if (villager.status === "leaving" && !villager.moveTarget && villager.movementQueue.length === 0) {
      if(!routeVillagerOut(grid,villager))defer(villager);
    }

    const movingStatuses = ["servicing","collecting-output","gathering","walking-to-work", "returning-to-campfire", "leaving", "fetching-input", "hauling-output", "returning-to-work"];
    if (gameDelta > 0 && movingStatuses.includes(villager.status)) {
      const arrived = advanceVillagerRoute(grid,villager, gameDelta,simulation.elapsedSeconds);
      if (arrived && villager.status === "leaving") villager.departed = true;
      if (arrived && villager.status === "returning-to-campfire") {
        const idlePosition = campfireIdlePosition(simulation.villagers.filter((candidate) => candidate.status === "idle").length,simulationCampfire(simulation));
        if(!worldToCell(grid,simulationCampfire(simulation))?.campfireOwner&&worldToCell(grid,idlePosition)?.walkable&&Math.hypot(villager.x-idlePosition.x,villager.y-idlePosition.y)<=grid.tileWidth){villager.x=idlePosition.x;villager.y=idlePosition.y;}
        villager.status = "idle";
        villager.targetX = undefined;
        villager.targetY = undefined;
        villager.moveTarget = undefined;
        villager.movementQueue = [];
        returnedToCampfire = true;
      }
      if(arrived&&villager.status==="servicing"&&services){
        const site=getWorksite(villager),target=villager.serviceTarget,spec=site?.serviceType&&specialSpec(site.serviceType);
        if(site&&target&&spec){
          if(site.serviceType==="apothecary"){
            const patient=simulation.villagers.find(v=>v.id===target.villagerId&&v.status!=="leaving");
            if(patient&&Math.hypot(patient.x-villager.x,patient.y-villager.y)<=grid.tileWidth*1.6){
              patient.health=Math.min(VILLAGER_HEALTH,(patient.health??VILLAGER_HEALTH)+8);patient.illUntil=undefined;
            }else{
              const soldier=services.entities.find(e=>e.id===target.id&&e.health>0&&e.team===services.team);
              if(soldier&&Math.hypot(soldier.x-villager.x,soldier.y-villager.y)<=grid.tileWidth*1.6)soldier.health=Math.min(soldier.maxHealth,soldier.health+8);
            }
          }
          else if(target.col!==undefined&&target.row!==undefined){const key=target.col+","+target.row,fire=services.fireSystem.cells.get(key);const burning=tileAt(grid,target.col,target.row),workerTile=worldToCell(grid,villager);const atEdge=!!burning?.structureId&&!!workerTile&&[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>tileAt(grid,workerTile.col+dx!,workerTile.row+dy!)?.structureId===burning.structureId);if(fire&&(atEdge||Math.hypot(target.x-villager.x,target.y-villager.y)<=grid.tileWidth*1.6)){fire.intensity-=25;if(fire.intensity<=0)services.fireSystem.cells.delete(key);}}
          villager.serviceReadyAt=simulation.elapsedSeconds+(spec.interval??1);
        }
        sendWorkerBack(villager);
        continue;
      }
      if(arrived&&villager.status==="collecting-output"){collectProductionOutput(simulation,villager.id);continue;}
      if(arrived&&villager.status==="gathering"){villager.status="working";villager.gatherReady=true;}
      if (arrived && villager.status === "walking-to-work") {
        villager.status = "working";
      } else if (arrived && villager.status === "fetching-input") {
        const store=getStorage(villager.targetStorageId);
        if(store?.layoutVersion!==2)pickupProductionInput(simulation,villager.id);
        else if(storageAccessPoints(grid,store,villager.id,villager).some(p=>Math.hypot(p.x-villager.x,p.y-villager.y)<.01)){const leg=storageTransferLeg(store,villager.id);if(leg)pickupProductionInput(simulation,villager.id,leg.amount);else sendWorkerBack(villager);}
      } else if (arrived && villager.status === "hauling-output") {
        const store=getStorage(villager.targetStorageId);
        if(store?.layoutVersion!==2||storageAccessPoints(grid,store,villager.id,villager).some(p=>Math.hypot(p.x-villager.x,p.y-villager.y)<.01))deliverCargo(villager);
      } else if (arrived && villager.status === "returning-to-work") {
        if (villager.logisticsTask === "fetch-input") {
          completeProductionInputDelivery(simulation, villager.id);
        } else {
          villager.logisticsTask = undefined;
          villager.targetStorageId = undefined;
          villager.returnWorksiteId = undefined;
          villager.status = "working";
        }

      }
    }
  }

  if (returnedToCampfire) assignAvailableWorkers(simulation);

  const targetKey=(p:NonNullable<Villager["serviceTarget"]>)=>p.villagerId??p.id??p.col+","+p.row;
  const serviceTargets=new Set(simulation.villagers.flatMap(v=>v.serviceTarget?[targetKey(v.serviceTarget)]:[]));
  if(services&&gameDelta>0)for(const site of simulation.worksites){
   if(site.kind!=="service"||!site.serviceType||site.enabled===false)continue;
   const spec=specialSpec(site.serviceType),worker=simulation.villagers.find(v=>v.id===site.workerIds[0]);
   if(!worker||!spec){site.waitingReason="Brak pracownika";continue;}
   if(waiting(worker))continue;
   if(worker.status==="servicing"&&!worker.moveTarget){sendWorkerBack(worker);continue;}
   if(worker.status!=="working"){site.waitingReason=worker.status==="servicing"?"Interwencja":"Oczekiwanie na pracownika";continue;}
   if((worker.serviceReadyAt??0)>simulation.elapsedSeconds)continue;
   const targets:NonNullable<Villager["serviceTarget"]>[] = site.serviceType==="apothecary"?[
    ...simulation.villagers.filter(v=>v!==worker&&v.status!=="leaving"&&((v.health??VILLAGER_HEALTH)<VILLAGER_HEALTH||(v.illUntil??0)>simulation.elapsedSeconds))
     .map(v=>({x:v.x,y:v.y,villagerId:v.id})),
    ...services.entities.filter(e=>e.kind==="unit"&&e.team===services.team&&e.health>0&&e.health<e.maxHealth).map(e=>({x:e.x,y:e.y,id:e.id})),
   ]:fireCells(services.fireSystem).map(f=>({...worldPositionForCell(grid,f.col,f.row)!,col:f.col,row:f.row}));
   const target=targets.filter(t=>!serviceTargets.has(targetKey(t))&&Math.hypot(t.x-site.x,t.y-site.y)<=(spec.range??150))
    .sort((a,b)=>Number(!!b.villagerId)-Number(!!a.villagerId)||Math.hypot(a.x-worker.x,a.y-worker.y)-Math.hypot(b.x-worker.x,b.y-worker.y))[0];
   if(!target){site.waitingReason=site.serviceType==="apothecary"?"Brak rannych w zasięgu":"Brak pożaru w zasięgu";continue;}
   if(!routeVillagerTo(grid,worker,target)){site.waitingReason="Brak dostępnej drogi";worker.serviceReadyAt=simulation.elapsedSeconds+2;continue;}
   serviceTargets.add(targetKey(target));
   worker.serviceTarget=target;worker.status="servicing";worker.returnWorksiteId=site.id;site.waitingReason="Interwencja";
  }

  const priests = simulation.villagers.filter(v => v.role === "priest" && v.status === "working");
  const claimed = new Set(priests.flatMap(priest => priest.blessingTargetId ? [priest.blessingTargetId] : []));
  for (const priest of priests) {
    if(waiting(priest))continue;
    if (priest.blessingReadyAt && priest.blessingReadyAt > simulation.elapsedSeconds) continue;
    const home = sites.get(priest.worksiteId ?? "");
    if (!home?.buildingType || home.enabled === false) continue;
    const service = RELIGIOUS_SERVICE[home.buildingType];
    const eligible = (v: Villager) => v.status !== "leaving" && v.role !== "priest" &&
      Math.hypot(v.x-home.x,v.y-home.y) <= service.range &&
      v.blessedUntil <= simulation.elapsedSeconds + service.delay;
    let target = simulation.villagers.find(v => v.id === priest.blessingTargetId && eligible(v));
    if (!target) {
      if(priest.blessingTargetId)claimed.delete(priest.blessingTargetId);
      target = simulation.villagers
        .filter(v => !claimed.has(v.id) && eligible(v))
        .sort((left, right) => left.blessedUntil - right.blessedUntil || Math.hypot(left.x - priest.x, left.y - priest.y) - Math.hypot(right.x - priest.x, right.y - priest.y))[0];
      priest.blessingTargetId = target?.id;
      priest.moveTarget = undefined;
      priest.movementQueue = [];
    }
    if (!target) {
      if(Math.hypot(priest.x-home.x,priest.y-home.y)>grid.tileWidth*3)sendWorkerBack(priest);
      priest.blessingReadyAt=simulation.elapsedSeconds+service.delay;
      continue;
    }
    claimed.add(target.id);
    if (Math.hypot(target.x - priest.x, target.y - priest.y) <= 68) {
      target.blessedUntil = simulation.elapsedSeconds + service.duration;
      priest.blessingTargetId = undefined;
      priest.blessingReadyAt = simulation.elapsedSeconds + service.delay;
      priest.moveTarget = undefined;
      priest.movementQueue = [];
      continue;
    }
    if (!priest.moveTarget && !routeVillagerTo(grid,priest,target)){
      priest.blessingTargetId=undefined;
      defer(priest);
    }
    if (gameDelta > 0) advanceVillagerRoute(grid,priest, gameDelta,simulation.elapsedSeconds);
  }
}
