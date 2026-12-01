import type {GameEntity} from "./world.ts";
import {specialSpec} from "./special-buildings.ts";
import {fireCells,type FireSystemState} from "./fire-system.ts";
import {type WorldGrid,worldToCell,worldPositionForCell,tileAt} from "./grid.ts";
import {repairInvalidPosition,planMovementRoute,routeToAny,installRoute,advanceUnitRoute} from "./movement.ts";
import {canStoreBatch,findStorageForBatch} from "./logistics.ts";
import {collectProductionOutput,advanceProduction,storeResource,pickupProductionInput,completeProductionInputDelivery,assignAvailableWorkers,campfireIdlePosition,simulationCampfire,BLESSING_DURATION_SECONDS,VILLAGER_MOVE_SPEED,type SimulationState,type Villager} from "./simulation.ts";

/** Actual civilian simulation extracted from the original single-player ticker.
 * The renderer and network transport do not participate in work, routing or resource delivery.
 */
function routeVillagerTo(grid:WorldGrid,villager: Villager, target: { x: number; y: number }): boolean {
  if (!repairInvalidPosition(grid, villager)) return false;
  const tile=worldToCell(grid,target);if(!tile)return false;
  let route: {x:number;y:number}[]|null=null;
  if(tile.structureId&&!tile.walkable){
    const candidates:{x:number;y:number}[]=[];
    for(let row=tile.row-6;row<=tile.row+6;row++)for(let col=tile.col-6;col<=tile.col+6;col++){
      if(!tileAt(grid,col,row)?.walkable||![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>tileAt(grid,col+dx!,row+dy!)?.structureId===tile.structureId))continue;
      candidates.push(worldPositionForCell(grid,col,row)!);
    }
    candidates.sort((a,b)=>Math.hypot(a.x-villager.x,a.y-villager.y)-Math.hypot(b.x-villager.x,b.y-villager.y));
    route=routeToAny(grid,villager,candidates);
  }else route=planMovementRoute(grid,villager,target);
  if (!route) return false;
  installRoute(villager, route.length ? route : [{x:villager.x,y:villager.y}]);
  return true;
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
  const result = advanceUnitRoute(grid, villager, VILLAGER_MOVE_SPEED * gameDelta);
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

export function advanceCivilianWorld(simulation:SimulationState,grid:WorldGrid,gameDelta:number,services?:{team:GameEntity["team"];entities:readonly GameEntity[];fireSystem:FireSystemState}):void{
  if (gameDelta > 0) advanceProduction(simulation, gameDelta);
  const sites=new Map(simulation.worksites.map(site=>[site.id,site])),stores=new Map(simulation.logistics.storages.map(storage=>[storage.id,storage]));
  const getWorksite = (villager: Villager) => sites.get(villager.returnWorksiteId??villager.worksiteId??"");
  const getStorage = (storageId: string | undefined) => stores.get(storageId??"");
  const sendWorkerBack = (villager: Villager): void => {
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
    const remaining: NonNullable<typeof villager.cargo> = [];
    for (const item of villager.cargo) {
      const stored = storeResource(simulation, storage.id, item.resource, item.amount);
      if (stored + 0.000001 < item.amount) remaining.push({ resource: item.resource, amount: item.amount - stored });
    }
    if (remaining.length) {
      villager.cargo = remaining;
      const alternative = simulation.logistics.storages
        .filter((candidate) => candidate.id !== storage.id && canStoreBatch(candidate,remaining))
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
    const lostStorage=(!!villager.targetStorageId||villager.logisticsTask==="deliver-output")&&!getStorage(villager.targetStorageId);
    const orphanCargo=!!villager.cargo?.length&&(lostSite||lostStorage||!villager.worksiteId&&villager.status!=="leaving");
    if(orphanCargo){
      const cargo=villager.cargo!;
      if(lostSite||!villager.worksiteId){if(!(sites.has(villager.worksiteId??"")&&sites.get(villager.worksiteId??"")?.enabled!==false)){villager.worksiteId=undefined;villager.role="laborer";}villager.returnWorksiteId=undefined;}
      const current=getStorage(villager.targetStorageId);
      if(!current||villager.logisticsTask!=="deliver-output"||!["hauling-output","waiting-at-storage","waiting-for-route"].includes(villager.status)){
        const storage=findStorageForBatch(simulation.logistics,cargo,villager);
        villager.targetStorageId=storage?.id;villager.logisticsTask="deliver-output";villager.moveTarget=undefined;villager.movementQueue=[];
        villager.status=storage?"hauling-output":"waiting-for-route";
      }
    }else if(!villager.cargo?.length&&(lostStorage||lostSite)){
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
      const destination = returning ? getWorksite(villager) : getStorage(villager.targetStorageId);
      if (destination) {
        const routed = routeVillagerTo(grid,villager, destination);
        if (routed) villager.status = returning ? "returning-to-work" : villager.logisticsTask === "fetch-input" ? "fetching-input" : "hauling-output";
        else {villager.status = "waiting-for-route";defer(villager);}
      } else {
        villager.status = "waiting-for-route";defer(villager);
      }
    }
    if (villager.status === "waiting-at-storage") {
      if (villager.logisticsTask === "fetch-input" && !villager.cargo) pickupProductionInput(simulation, villager.id);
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
      if(!routeVillagerTo(grid,villager, simulationCampfire(simulation)))defer(villager);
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
        if(worldToCell(grid,idlePosition)?.walkable&&Math.hypot(villager.x-idlePosition.x,villager.y-idlePosition.y)<=grid.tileWidth){villager.x=idlePosition.x;villager.y=idlePosition.y;}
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
          if(site.serviceType==="apothecary"){const patient=services.entities.find(e=>e.id===target.id&&e.health>0&&e.team===services.team);if(patient&&Math.hypot(patient.x-villager.x,patient.y-villager.y)<=grid.tileWidth*1.6)patient.health=Math.min(patient.maxHealth,patient.health+8);}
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
        pickupProductionInput(simulation, villager.id);
      } else if (arrived && villager.status === "hauling-output") {
        deliverCargo(villager);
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

  if(services&&gameDelta>0)for(const site of simulation.worksites){
   if(site.kind!=="service"||!site.serviceType||site.enabled===false)continue;
   const spec=specialSpec(site.serviceType),worker=simulation.villagers.find(v=>v.id===site.workerIds[0]);
   if(!worker||!spec){site.waitingReason="Brak pracownika";continue;}
   if(waiting(worker))continue;
   if(worker.status==="servicing"&&!worker.moveTarget){sendWorkerBack(worker);continue;}
   if(worker.status!=="working"){site.waitingReason=worker.status==="servicing"?"Interwencja":"Oczekiwanie na pracownika";continue;}
   if((worker.serviceReadyAt??0)>simulation.elapsedSeconds)continue;
   const targets:NonNullable<Villager["serviceTarget"]>[] = site.serviceType==="apothecary"?services.entities.filter(e=>e.kind==="unit"&&e.team===services.team&&e.health>0&&e.health<e.maxHealth).map(e=>({x:e.x,y:e.y,id:e.id})):fireCells(services.fireSystem).map(f=>({...worldPositionForCell(grid,f.col,f.row)!,col:f.col,row:f.row}));
   const target=targets.filter(t=>Math.hypot(t.x-site.x,t.y-site.y)<=(spec.range??150)).sort((a,b)=>Math.hypot(a.x-worker.x,a.y-worker.y)-Math.hypot(b.x-worker.x,b.y-worker.y))[0];
   if(!target){site.waitingReason=site.serviceType==="apothecary"?"Brak rannych w zasięgu":"Brak pożaru w zasięgu";continue;}
   if(!routeVillagerTo(grid,worker,target)){site.waitingReason="Brak dostępnej drogi";worker.serviceReadyAt=simulation.elapsedSeconds+2;continue;}
   worker.serviceTarget=target;worker.status="servicing";worker.returnWorksiteId=site.id;site.waitingReason="Interwencja";
  }

  // Priests roam between residents. Blessings expire, so they revisit the least recently blessed people.
  for (const priest of simulation.villagers.filter((villager) => villager.role === "priest" && villager.status === "working")) {
    if(waiting(priest))continue;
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
    if (!priest.moveTarget && priest.movementQueue.length === 0&&!routeVillagerTo(grid,priest, target))defer(priest);
    if (gameDelta > 0) advanceVillagerRoute(grid,priest, gameDelta,simulation.elapsedSeconds);
  }
}
