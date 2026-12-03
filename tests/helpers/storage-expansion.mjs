import {storageExpansionPoints} from "../../src/engine/construction.ts";
export function expandAtEdge(session,parent,side=0){
 const view=session.snapshot(side),anchors=view.entities.filter(e=>e.id===parent.id||e.storageParentId===parent.id);
 let last;for(const p of storageExpansionPoints(parent,anchors)){try{session.command(side,{type:"expand-storage",building:parent.id,...p});return p;}catch(e){if(e.status!==400)throw e;last=e;}}
 throw last??Error("No warehouse edge");
}
