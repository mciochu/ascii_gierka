import {stockpileBaySize} from "./storage-layout.ts";
/** Shared world-local vector geometry for physical goods. The inventory is
 * never inferred from graphics. All camera quarters use the usual renderer. */
import {architecturalGeometry} from "./building-models.ts";
import type {BuildingGeometrySpec,BuildingSurface,BuildingSurfaceKind,Point3D} from "./building-geometry.ts";
import type {ResourceId,StorageType,StorageStack} from "./logistics.ts";
const colors:Record<ResourceId,number>={
 wood:0xa87a42,stone:0xb8b6a7,iron:0x87959e,pitch:0x50443b,wheat:0xd9b94e,flour:0xe1d6b7,hops:0x75914a,beer:0x9b6837,
 cows:0xa68e72,apples:0xb84f3b,cheese:0xe2bf53,meat:0xa45b4b,bread:0xc38d47,bow:0x966d3f,crossbow:0x83705b,spear:0xb7b0a0,pike:0x8d999e,mace:0x7d858b,sword:0xc3c9c7,leatherArmor:0x8b624a,plateArmor:0x9da8ae
};
const shade=(c:number,n:number)=>[16,8,0].reduce((v,s)=>v|(Math.max(0,Math.min(255,((c>>s)&255)+n))<<s),0);
export function storageVisual(type:StorageType,width:number,height:number,origin:{x:number;y:number},stacks:readonly StorageStack[],inspect=false):BuildingGeometrySpec{
 const base=architecturalGeometry(type,width,height)!;
 if(type!=="stockpile"&&!inspect)return base;
 const surfaces:BuildingSurface[]=type==="stockpile"?[...base.surfaces]:[];
 const point=(x:number,y:number,z:number):Point3D=>({x,y,z});
 const poly=(kind:BuildingSurfaceKind,vertices:Point3D[],color:number,topDown=false,normal?:{x:number;y:number})=>surfaces.push({kind,vertices,fill:color,stroke:shade(color,-39),width:.4,topDown,normal});
 const box=(x:number,y:number,w:number,d:number,z:number,h:number,c:number)=>{
  const l=x-w/2,r=x+w/2,t=y-d/2,b=y+d/2,H=z+h;
  poly("wall",[point(l,b,z),point(r,b,z),point(r,b,H),point(l,b,H)],c,false,{x:0,y:1});
  poly("wall",[point(l,t,z),point(r,t,z),point(r,t,H),point(l,t,H)],c,false,{x:0,y:-1});
  poly("wall",[point(r,t,z),point(r,b,z),point(r,b,H),point(r,t,H)],shade(c,-24),false,{x:1,y:0});
  poly("wall",[point(l,t,z),point(l,b,z),point(l,b,H),point(l,t,H)],shade(c,-24),false,{x:-1,y:0});
  poly("roof",[point(l,t,H),point(r,t,H),point(r,b,H),point(l,b,H)],shade(c,22),true);
 };
 const cylinder=(x:number,y:number,r:number,z:number,h:number,c:number)=>{
  const n=8,points=Array.from({length:n},(_,i)=>({x:x+r*Math.cos(i*Math.PI*2/n),y:y+r*Math.sin(i*Math.PI*2/n)}));
  for(let i=0;i<n;i++){const a=points[i]!,b=points[(i+1)%n]!,ang=(i+.5)*Math.PI*2/n;poly("wall",[point(a.x,a.y,z),point(b.x,b.y,z),point(b.x,b.y,z+h),point(a.x,a.y,z+h)],shade(c,Math.round(Math.sin(ang)*12)),false,{x:Math.cos(ang),y:Math.sin(ang)});}
  poly("roof",points.map(p=>point(p.x,p.y,z+h)),shade(c,20),true);
 };
 const W=width*25,D=height*25;
 const floorZ=type==="stockpile"?1.5:1;
 if(type!=="stockpile"){
  box(0,0,W*.9,D*.9,0,1,0xaa9675);
  // Cutaway: low perimeter keeps the outline, leaving the true south doorway open.
  for(const x of [-W*.43,W*.43])box(x,0,3,D*.89,1,5,0xb7a180);
  box(0,-D*.43,W*.89,3,1,5,0xb7a180);
  for(const x of [-W*.29,W*.29])box(x,D*.43,W*.28,3,1,5,0xb7a180);
 }
 for(const s of stacks){
  if(!(s.amount>0))continue;
  const x=s.x-origin.x,y=s.y-origin.y,color=colors[s.resource],max=Math.max(1,s.maximum),fraction=Math.min(1,s.amount/max),n=Math.max(1,Math.ceil(fraction*4));
  const bay=stockpileBaySize(width,height);
  const size=type==="stockpile"?Math.min(bay.width,bay.height)*25*.88:Math.min(24,W*.24,D*.24);
  const a=size/2,z=floorZ,r=s.resource;
  if(r==="wood"||r==="iron"||r==="stone"){
   const rows=r==="stone"?2:3;
   for(let layer=0;layer<n;layer++)for(let j=0;j<rows;j++){
    const c=shade(color,(j%2)*9),h=(r==="stone"?.19:.14)*size;
    if(r==="stone")for(const dx of [-1,1])box(x+dx*a*.49,y+(j-.5)*a*.9,a*.91,a*.8,z+layer*h,h,c);
    else box(x,y+(j-1)*a*.6,size,a*.52,z+layer*h,h,c);
   }
  }else if(r==="beer"||r==="pitch"||r==="flour"||r==="hops"||r==="wheat"){
   for(let i=0;i<n;i++){const px=x+(i%2-.5)*a,py=y+(Math.floor(i/2)-.5)*a;const h=size*(r==="wheat"?.48:r==="flour"?.25:.35);
    cylinder(px,py,a*.47,z,h,color);
    if(r==="beer"||r==="pitch")cylinder(px,py,a*.50,z+h*.38,1,0x554b3b);
    if(r==="wheat")box(px,py,a*.15,a*.15,z+h,size*.12,0xe5cc75);
   }
  }else if(type==="granary"){
   box(x,y,size*.9,size*.8,z,2,0x8a6c45);
   for(let i=0;i<n;i++){const px=x+(i%2-.5)*a,py=y+(Math.floor(i/2)-.5)*a;cylinder(px,py,a*.40,z+2,3+fraction*4,color);}
  }else{
   // Weapon rack: polearms vertical, armour and blades in distinct colours.
   box(x,y,size*.9,size*.75,z,2,0x886440);
   for(let i=0;i<n;i++){const px=x+(i-(n-1)/2)*size/5;box(px,y,Math.max(1.5,size*.10),3,z+2,r==="leatherArmor"||r==="plateArmor"?5:10,color);}
  }
 }
 return {width:W,depth:D,height:Math.max(...surfaces.flatMap(s=>s.vertices.map(v=>v.z))),surfaces,platforms:[],walkableFloor:type==="stockpile"};
}

/** Quarry's local 2x2 staging pad is a real buffer, not stockpile inventory. */
export function quarryStorageVisual(base:BuildingGeometrySpec,origin:{x:number;y:number},amount:number):BuildingGeometrySpec{
 const x=origin.x+(8-base.width/50)*25,y=origin.y+(3-base.depth/50)*25;
 const goods=storageVisual("stockpile",2,2,{x,y},[{moduleId:"quarry",slot:0,resource:"stone",amount,maximum:8,x,y}],true);
 const extra=goods.surfaces.slice(architecturalGeometry("stockpile",2,2)!.surfaces.length).map(s=>({...s,vertices:s.vertices.map(v=>({...v,x:v.x+x-origin.x,y:v.y+y-origin.y}))}));
 return {...base,surfaces:[...base.surfaces,...extra]};
}
