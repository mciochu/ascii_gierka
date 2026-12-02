import {worldToCell,type WorldGrid,type WorldPoint} from "./grid.ts";

export type GatheringSource = "forest" | "deer";
export type GatheringCheckpoint = [string,number[]][];

const REGROWTH = {
  forest: {capacity:1,seconds:180},
  deer: {capacity:2,seconds:120},
} as const;

/** Shared across factions. Only recently used trees and hunting spots need state. */
export function createResourceNodes(grid: WorldGrid) {
  const recovering = new Map<string,number[]>();
  const nodeKey = (source:GatheringSource,point:WorldPoint) => {
    const tile=worldToCell(grid,point);
    if(!tile?.walkable || source==="forest"&&tile.terrain!=="forest")return undefined;
    return source+":"+(tile.row*grid.columns+tile.col);
  };
  function trim(key:string,now:number) {
    const active=recovering.get(key)?.filter(readyAt=>readyAt>now)??[];
    if(active.length)recovering.set(key,active);else recovering.delete(key);
    return active;
  }
  function available(source:GatheringSource,point:WorldPoint,now:number):boolean {
    const key=nodeKey(source,point);
    return key!==undefined&&trim(key,now).length<REGROWTH[source].capacity;
  }
  function harvest(source:GatheringSource,point:WorldPoint,now:number):boolean {
    const key=nodeKey(source,point);
    if(key===undefined)return false;
    const active=trim(key,now);
    if(active.length>=REGROWTH[source].capacity)return false;
    active.push(now+REGROWTH[source].seconds);
    recovering.set(key,active);
    return true;
  }
  function checkpoint(now:number):GatheringCheckpoint {
    return [...recovering].map(([key,times]):[string,number[]]=>[key,times.filter(readyAt=>readyAt>now)])
      .filter(([,times])=>times.length>0);
  }
  function prune(now:number) {
    for (const key of recovering.keys()) trim(key,now);
  }
  function restore(records:GatheringCheckpoint=[]) {
    recovering.clear();
    for (const [key,readyAt] of records) recovering.set(key,readyAt);
  }
  return {available,harvest,checkpoint,prune,restore};
}
