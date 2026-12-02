import {RESOURCE_ICONS,UNIT_ICONS,HUD_ICONS} from "./hud-icons.ts";
import {BUILDING_ICON_PATHS,buildingIconPath} from "./building-icons.ts";
export const CONTROL_ICONS:Readonly<Record<string,string>>={
 castle:"M3 21V7h4V3h4v4h2V3h4v4h4v14H3m6 0v-6a3 3 0 0 1 6 0v6",
 wall:"M2 5h20v15H2zM2 10h20M2 15h20M7 5v5m10-5v5m-5 0v5M7 15v5m10-5v5",
 gate:"M3 21V3h18v18M7 21V11a5 5 0 0 1 10 0v10M10 9v12m4-12v12",
 house:"M2 11l10-8 10 8M5 10v11h14V10M10 21v-7h4v7",
 church:"M12 2v7M9 5h6M3 13l9-5 9 5M6 12v9h12v-9M10 21v-5h4v5",
 storage:"M3 7l9-4 9 4v13H3zM3 7l9 4 9-4M12 11v9",
 industry:"M3 21v-9l6 3V9l6 3V5h5v16H3M6 18h2m4 0h2m3 0h2",
 agriculture:"M12 22V3m0 14C4 17 2 11 2 8c6 0 10 4 10 9m0-4C20 13 22 7 22 4c-6 0-10 4-10 9",
 food:"M4 13h16l-2 7H6zM7 9c-2-2 2-3 0-6m5 6c-2-2 2-3 0-6m5 6c-2-2 2-3 0-6",
 weapons:"M4 20L20 4M14 4h6v6M3 13l8 8m-6-2l-3 3M5 4l15 15m-1-5l3 3-5 5-3-3",
 bow:"M4 3C22 3 22 21 4 21l8-9zM2 12h20m-4-3l4 3-4 3",
 spear:"M4 20L20 4m-7 1l8-3-3 8M2 22l3-3",
 horse:"M5 21h14l-2-4c-2-2-1-5 1-7L11 3 8 8l-4 5 4 3 4-3",
 siege:"M3 17h18M5 17l7-9 5 9M12 8l8-6M3 5l9 3M5 17a3 3 0 1 0 0 6 3 3 0 1 0 0-6m14 0a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
 shield:"M12 2l9 4v6c0 5-4 8-9 10-5-2-9-5-9-10V6zM12 6v12",
 stop:"M5 5h14v14H5z", move:"M3 12h18m-7-7l7 7-7 7", plus:"M12 4v16M4 12h16", minus:"M4 12h16", close:"M5 5l14 14M19 5L5 19",
 hammer:"M3 21l11-11m-2-7l-4 4 8 8 4-4z", fire:"M12 2c1 6 7 8 7 14a7 7 0 0 1-14 0c0-4 3-6 4-9 0 5 3 5 3-5z",
 water:"M2 8q5-4 10 0t10 0M2 13q5-4 10 0t10 0M2 18q5-4 10 0t10 0",
 market:"M3 9h18l-3-6H6zM5 9v12h14V9M9 21v-7h6v7",
 ladder:"M6 2v20M18 2v20M6 6h12M6 12h12M6 18h12",
 pause:"M8 4v16M16 4v16", play:"M7 4l14 8-14 8z", town:"M2 21V11l5-4 5 4v10m0 0V6l5-4 5 4v15M4 21h18"
};

export const CATEGORY_ICONS=Object.freeze(Object.fromEntries(["castle","industry","agriculture","town","weapons","food"].map(id=>[id,CONTROL_ICONS[id]!])));
export const ICON_REGISTRY=Object.freeze({...Object.fromEntries(Object.entries(BUILDING_ICON_PATHS).map(([id,path])=>["building:"+id,path])),...Object.fromEntries(Object.entries(RESOURCE_ICONS).map(([id,path])=>["res:"+id,path])),...Object.fromEntries(Object.entries(UNIT_ICONS).map(([id,path])=>["unit:"+id,path])),...Object.fromEntries(Object.entries(HUD_ICONS).map(([id,path])=>["ui:"+id,path])),...Object.fromEntries(Object.entries(CONTROL_ICONS).map(([id,path])=>["cmd:"+id,path]))});
export function resolveIcon(id:string):{path:string;known:boolean;building:boolean}{
 const qualified=Object.hasOwn(ICON_REGISTRY,id)?ICON_REGISTRY[id]:undefined;
 const building=id.startsWith("building:")?buildingIconPath(id.slice(9)):buildingIconPath(id);
 const path=qualified??building??(Object.hasOwn(UNIT_ICONS,id)?UNIT_ICONS[id]:undefined)??(Object.hasOwn(CONTROL_ICONS,id)?CONTROL_ICONS[id]:undefined);
 return {path:path??HUD_ICONS.unknown!,known:!!path,building:!!building||id.startsWith("building:")};
}
const templates=new Map<string,SVGSVGElement>();
// Every call receives its own DOM node; only immutable SVG templates are cached.
export function createActionIcon(id:string,_legacyCategory?:string):SVGSVGElement{
 const cached=templates.get(id);if(cached)return cached.cloneNode(true) as SVGSVGElement;
 const icon=resolveIcon(id);
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");svg.setAttribute("class","action-icon"+(icon.building?" building-icon":""));
 svg.setAttribute("data-icon-id",id);if(!icon.known)svg.setAttribute("data-icon-missing",id);
 svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.55");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
 const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",icon.path);svg.append(path);templates.set(id,svg);return svg.cloneNode(true) as SVGSVGElement;
}
export function hydrateIcons(root:ParentNode=document):void{
 for(const el of root.querySelectorAll<HTMLElement>("[data-hud-icon]")){
 const id=el.dataset.hudIcon!;if(el.firstElementChild?.getAttribute("data-icon-id")===id)continue;el.replaceChildren(createActionIcon(id));
 }
}
export function iconMarkup(id:string):string{return createActionIcon(id).outerHTML;}
