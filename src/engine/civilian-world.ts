import {type WorldGrid,worldToCell,worldPositionForCell} from "./grid.ts";
import {repairInvalidPosition,planMovementRoute,installRoute,advanceUnitRoute} from "./movement.ts";
import {canStoreResource} from "./logistics.ts";
import {RESOURCE_DEFINITIONS} from "./economy-rules.ts";
import {advanceProduction,storeResource,pickupProductionInput,completeProductionInputDelivery,syncPopulationCounters,assignAvailableWorkers,campfireIdlePosition,simulationCampfire,BLESSING_DURATION_SECONDS,VILLAGER_MOVE_SPEED,type SimulationState,type Villager} from "./simulation.ts";

/** Actual civilian simulation extracted from the original single-player ticker.
 * The renderer and network transport do not participate in work, routing or resource delivery.
 */
function routeVillagerTo(grid:WorldGrid,villager: Villager, target: { x: number; y: number }): boolean {
  if (!repairInvalidPosition(grid, villager)) return false;
  const route = planMovementRoute(grid, villager, target);
  if (!route) return false;
  installRoute(villager, route.length ? route : [{x:villager.x,y:villager.y}]);
  return true;
}

function routeVillagerOut(grid:WorldGrid,villager: Villager): void {
  const current = worldToCell(grid, villager);
  if (!current) return;
  const edgeTiles = grid.tiles.filter((tile) =>
    tile.walkable && (tile.row === 0 || tile.row === grid.rows - 1 || tile.col === 0 || tile.col === grid.columns - 1)
  );
  edgeTiles.sort((left, right) =>
    (Math.abs(left.col - current.col) + Math.abs(left.row - current.row)) -
    (Math.abs(right.col - current.col) + Math.abs(right.row - current.row))
  );
  for (const tile of edgeTiles.slice(0, 12)) {
    const exit = worldPositionForCell(grid, tile.col, tile.row);
    if (exit && routeVillagerTo(grid,villager, exit)) return;
  }
}

function advanceVillagerRoute(grid:WorldGrid,villager: Villager, gameDelta: number): boolean {
  if (!villager.moveTarget) return false;
  const result = advanceUnitRoute(grid, villager, VILLAGER_MOVE_SPEED * gameDelta);
  if (result === "blocked") {
    const destination = villager.movementQueue.at(-1) ?? villager.moveTarget;
    if (destination && routeVillagerTo(grid,villager, destination)) return false;
    villager.moveTarget = undefined;
    villager.movementQueue = [];
    return false;
  }
  return !villager.moveTarget && villager.movementQueue.length === 0;
}

export function advanceCivilianWorld(simulation:SimulationState,grid:WorldGrid,gameDelta:number):void{
  if (gameDelta > 0) advanceProduction(simulation, gameDelta);
  const getWorksite = (villager: Villager) =>
    simulation.worksites.find((site) => site.id === (villager.returnWorksiteId ?? villager.worksiteId));
  const getStorage = (storageId: string | undefined) =>
    simulation.logistics.storages.find((storage) => storage.id === storageId);
  const sendWorkerBack = (villager: Villager): void => {
    const site=getWorksite(villager);
    if(site&&site.enabled!==false&&villager.worksiteId===site.id){villager.status="returning-to-work";}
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
    return true;
  };

  let returnedToCampfire = false;
  for (const villager of simulation.villagers) {
    // Building destruction can invalidate either leg of a physical delivery.
    // Never discard cargo or recreate it from a stale production buffer.
    const activeSite=getWorksite(villager);
    const lostSite=!!(villager.returnWorksiteId||villager.worksiteId)&&(!activeSite||activeSite.enabled===false);
    const lostStorage=!!villager.targetStorageId&&!getStorage(villager.targetStorageId);
    const orphanCargo=!!villager.cargo?.length&&(lostSite||lostStorage||!villager.worksiteId&&villager.status!=="leaving");
    if(orphanCargo){
      const cargo=villager.cargo!;
      if(lostSite||!villager.worksiteId){villager.worksiteId=undefined;villager.returnWorksiteId=undefined;villager.role="laborer";}
      const current=getStorage(villager.targetStorageId);
      if(!current||villager.logisticsTask!=="deliver-output"){
        const storage=simulation.logistics.storages.filter(s=>cargo.every(item=>s.type===RESOURCE_DEFINITIONS[item.resource].storage&&canStoreResource(s,item.resource,item.amount))).sort((a,b)=>Math.hypot(a.x-villager.x,a.y-villager.y)-Math.hypot(b.x-villager.x,b.y-villager.y))[0];
        villager.targetStorageId=storage?.id;villager.logisticsTask="deliver-output";villager.moveTarget=undefined;villager.movementQueue=[];
        villager.status=storage?"hauling-output":"waiting-for-route";
      }
    }else if(!villager.cargo?.length&&(lostStorage||lostSite)){
      villager.targetStorageId=undefined;villager.logisticsTask=undefined;
      if(lostSite){villager.worksiteId=undefined;villager.returnWorksiteId=undefined;}
      sendWorkerBack(villager);
    }
    if (villager.status === "walking-to-work" && !villager.moveTarget && villager.movementQueue.length === 0) {
      const target = { x: villager.targetX ?? villager.x, y: villager.targetY ?? villager.y };
      if (!routeVillagerTo(grid,villager, target)) {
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
        const routed = routeVillagerTo(grid,villager, destination);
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
      if (site && !routeVillagerTo(grid,villager, site)) {
        villager.status = "waiting-for-route";
        site.waitingReason = "Pracownik nie ma drożnej trasy powrotnej";
      }
    }
    if (villager.status === "returning-to-campfire" && !villager.moveTarget && villager.movementQueue.length === 0) {
      routeVillagerTo(grid,villager, simulationCampfire(simulation));
    }
    if (villager.status === "leaving" && !villager.moveTarget && villager.movementQueue.length === 0) {
      routeVillagerOut(grid,villager);
    }

    const movingStatuses = ["walking-to-work", "returning-to-campfire", "leaving", "fetching-input", "hauling-output", "returning-to-work"];
    if (gameDelta > 0 && movingStatuses.includes(villager.status)) {
      const arrived = advanceVillagerRoute(grid,villager, gameDelta);
      if (arrived && villager.status === "leaving") villager.departed = true;
      if (arrived && villager.status === "returning-to-campfire") {
        const idlePosition = campfireIdlePosition(simulation.villagers.filter((candidate) => candidate.status === "idle").length,simulationCampfire(simulation));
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
    if (!priest.moveTarget && priest.movementQueue.length === 0) routeVillagerTo(grid,priest, target);
    if (gameDelta > 0) advanceVillagerRoute(grid,priest, gameDelta);
  }
}
