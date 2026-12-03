import { Container, Graphics } from "pixi.js";
import {cameraBuildingSurfaces,keepGeometry,spatialPointOnCameraPlane,KEEP_FOOTPRINT,type BuildingGeometrySpec,type ProjectionMode} from "./building-geometry.ts";
import {setDepthDescriptor} from "./depth-order.ts";
interface KeepVisual {art:Graphics;front?:Graphics;spec:BuildingGeometrySpec;mode:ProjectionMode;rise:number;quarter:number;id?:string;}
const states=new WeakMap<Container,KeepVisual>();
function paint(art:Graphics,spec:BuildingGeometrySpec,mode:ProjectionMode,rise=0,part:"all"|"body"|"front"="all",quarter=0):void{
  art.clear();
  // In the flat camera, roof surfaces must cover equipment below them even
  // if the equipment was authored later. Stable sorting preserves coplanar details.
  const surfaces=cameraBuildingSurfaces(spec,mode==="top-down",quarter);
  for(const surface of surfaces){
    if(part==="front"&&!surface.foreground||part==="body"&&surface.foreground)continue;
    const points=surface.vertices.flatMap(v=>{const p=spatialPointOnCameraPlane({...v,z:v.z+rise},mode,quarter);return [p.x,p.y];});
    art.poly(points).fill(surface.fill).stroke({color:surface.stroke,width:surface.width,join:"round"});
  }
}
function redraw(state:KeepVisual):void{
  paint(state.art,state.spec,state.mode,state.rise,state.front?"body":"all",state.quarter);
  if(state.front){state.front.visible=state.mode!=="top-down";paint(state.front,state.spec,state.mode,state.rise,"front",state.quarter);}
}
export function drawVectorKeep(parent:Container,enemy:boolean,columns:number=KEEP_FOOTPRINT.width,rows:number=KEEP_FOOTPRINT.height,depthId?:string):Graphics{
  return drawVectorGeometry(parent,keepGeometry(columns,rows,enemy),depthId,"keep-vector-geometry");
}
export function drawVectorGeometry(parent:Container,spec:BuildingGeometrySpec,depthId?:string,label="building-vector-geometry"):Graphics{
  const art=new Graphics();art.label=label;art.eventMode="none";
  const mode="dimetric";
  const state:KeepVisual={art,spec,mode,rise:0,quarter:0,id:depthId};
  if(depthId&&parent.parent&&spec.platforms.length&&spec.surfaces.some(s=>s.parapetAnchor)){
    const front=new Graphics();front.label="keep-front-parapet:"+depthId;front.eventMode="none";
    parent.parent.addChild(front);state.front=front;
    parent.on("destroyed",()=>{if(!front.destroyed)front.destroy();});
  }
  states.set(parent,state);redraw(state);parent.addChild(art);return art;
}
export function hasVectorGeometry(parent:Container):boolean{return states.has(parent);}
export function vectorGeometryHeight(parent:Container):number|undefined{return states.get(parent)?.spec.height;}
export function replaceVectorGeometry(parent:Container,spec:BuildingGeometrySpec):void{const state=states.get(parent);if(state&&state.spec!==spec){state.spec=spec;redraw(state);}}
export function setVectorKeepProjection(parent:Container,flat:boolean,rise?:number,quarter=0):void{
  const state=states.get(parent);if(!state)return;
  const mode=flat?"top-down":"dimetric",nextRise=rise??state.rise;
  if(state.mode!==mode||state.rise!==nextRise||state.quarter!==quarter){state.mode=mode;state.rise=nextRise;state.quarter=quarter;redraw(state);}
  const {spec,front,id}=state;
  if(id){
    const d={x:parent.x,y:parent.y,id,width:spec.width,depth:spec.depth,height:spec.height,z:nextRise,walkableFloor:spec.walkableFloor};
    setDepthDescriptor(parent,{...d,barrier:"body"});
    parent.zIndex=parent.x+parent.y;
    if(front&&!front.destroyed){
      front.position.set(parent.x,parent.y);front.zIndex=parent.x+parent.y+.25;
      setDepthDescriptor(front,{...d,barrier:"parapet"});
    }
  }
}
