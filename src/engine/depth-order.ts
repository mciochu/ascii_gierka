import type {Container} from "pixi.js";
import {ISO_PROJECTION,rotateMapVector} from "./grid.ts";
export interface DepthDescriptor {
  x:number;y:number;z?:number;platformZ?:number;
  id?:string;platformId?:string;
  /** Spatial occlusion barriers split GPU glyph runs, not individual glyphs. */
  barrier?:"body"|"parapet";
  width?:number;depth?:number;height?:number;
  base?:number;
  walkableFloor?:boolean;
  airborne?:boolean;
}
const descriptors=new WeakMap<Container,DepthDescriptor>();
export function setDepthDescriptor(node:Container,descriptor:DepthDescriptor):void{descriptors.set(node,descriptor);}
export function getDepthDescriptor(node:Container):DepthDescriptor{return descriptors.get(node)??{x:node.x,y:node.y,base:node.x+node.y};}
export function barrierKey(d:DepthDescriptor,quarter=0):number{const p=rotateMapVector(d.x,d.y,quarter);return p.x+p.y+(d.barrier==="parapet"?.25:0);}
export function depthSortKey(d:DepthDescriptor,barriers:readonly DepthDescriptor[],flat:boolean,quarter=0):number{
  if(d.barrier)return barrierKey(d,quarter);
  let result=barrierKey(d,quarter)+(d.base===undefined?0:d.base-d.x-d.y);
  for(const b of barriers){
    if(b.barrier!=="body")continue;
    const {x:dx,y:dy}=rotateMapVector(d.x-b.x,d.y-b.y,quarter);
    const h=b.height??75,w=((quarter%2?b.depth:b.width)??200)/2,l=((quarter%2?b.width:b.depth)??200)/2;
    const k=barrierKey(b,quarter);
    if(b.walkableFloor&&Math.abs(dx)<w&&Math.abs(dy)<l){result=Math.max(result,k+.375);continue;}
    if(d.platformId&&b.id&&d.platformId.startsWith(b.id+":")){
      // Front crenels cover roof occupants. Legacy intermediate states
      // remain behind the opaque volume.
      result=(d.platformZ??d.z??0)>=h-1e-6?k+.125:k-.125;
      continue;
    }
    const projectedX=(dx-dy)*ISO_PROJECTION.xAxis,projectedY=(dx+dy)*ISO_PROJECTION.yAxis-(d.z??0)+(b.z??0);
    if(flat){
      if(Math.abs(dx)>w+20||Math.abs(dy)>l+20)continue;
    }else if(Math.abs(projectedX)>(w+l)*ISO_PROJECTION.xAxis+25||
      projectedY<-(w+l)*ISO_PROJECTION.yAxis-h-37||
      projectedY>(w+l)*ISO_PROJECTION.yAxis+25)continue;
    // The camera looks towards the positive map axes. A ray parallel to its
    // horizontal view direction determines if the anchor lies behind the keep.
    const enter=Math.max(-w-dx,-l-dy),exit=Math.min(w-dx,l-dy);
    if(d.airborne&&!flat){
      // A camera ray rises as it approaches the viewer. Only an actual
      // intersection with the building volume can hide a flying projectile.
      const z=d.z??0,base=b.z??0,top=base+h;
      const slope=2*ISO_PROJECTION.yAxis;
      const obstructed=enter<=exit&&exit>0&&z+Math.max(0,enter)*slope<top&&z+exit*slope>=base;
      result=obstructed?Math.min(result,k-.125):Math.max(result,k+.375);
      continue;
    }
    const behind=enter<=exit?exit>0:dx+dy<0;
    if((d.z??0)>(b.z??0)+h+12)continue;
    result=behind?Math.min(result,k-.125):Math.max(result,k+.375);
  }
  return result;
}
