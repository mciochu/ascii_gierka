import type {MatchSnapshot} from "../engine/game-definitions.ts";
interface Identified {id:string}
interface RowDelta<T> {upsert:T[];remove:string[];order?:string[]}
export interface SnapshotDelta {meta:Partial<Omit<MatchSnapshot,"entities"|"civilians">>;entities:RowDelta<MatchSnapshot["entities"][number]>;civilians:RowDelta<MatchSnapshot["civilians"][number]>}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function diffRows<T extends Identified>(before:T[],after:T[]):RowDelta<T>{
 const old=new Map(before.map(r=>[r.id,r])),next=new Set(after.map(r=>r.id));
 const upsert=after.filter(r=>!equal(old.get(r.id),r)),remove=before.filter(r=>!next.has(r.id)).map(r=>r.id);
 const predicted=before.filter(r=>next.has(r.id)).map(r=>r.id).concat(upsert.filter(r=>!old.has(r.id)).map(r=>r.id));
 const actual=after.map(r=>r.id);
 return {upsert,remove,...(!equal(predicted,actual)?{order:actual}:{})};
}
function applyRows<T extends Identified>(before:T[],delta:RowDelta<T>):T[]{
 const rows=new Map(before.map(r=>[r.id,r]));for(const id of delta.remove)rows.delete(id);for(const r of delta.upsert)rows.set(r.id,r);
 return delta.order?delta.order.map(id=>rows.get(id)).filter((r):r is T=>!!r):[...rows.values()];
}
export function createSnapshotDelta(before:MatchSnapshot,after:MatchSnapshot):SnapshotDelta{
 const {entities,civilians,...meta}=after;
 const changed=Object.fromEntries(Object.entries(meta).filter(([k,v])=>!equal(before[k as keyof MatchSnapshot],v)));
 return {meta:changed,entities:diffRows(before.entities,entities),civilians:diffRows(before.civilians,civilians)};
}
export function applySnapshotDelta(before:MatchSnapshot,delta:SnapshotDelta):MatchSnapshot{
 return {...before,...delta.meta,entities:applyRows(before.entities,delta.entities),civilians:applyRows(before.civilians,delta.civilians)};
}
