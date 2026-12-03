import {stockpileBaySize,stockpileBayCenter} from "./storage-layout.ts";
/** Shared world-local vector geometry for physical goods. The inventory is
 * never inferred from graphics. All camera quarters use the usual renderer. */
import {architecturalGeometry} from "./building-models.ts";
import type {BuildingGeometrySpec,BuildingSurface,BuildingSurfaceKind,Point3D} from "./building-geometry.ts";
import type {ResourceId,StorageType,StorageStack} from "./logistics.ts";
const colors:Record<ResourceId,number>={
 wood:0x917047,stone:0xb6a588,iron:0x788087,pitch:0x4f4134,wheat:0xbca05d,flour:0xd0c1a2,hops:0x75834e,beer:0x8e6942,
 cows:0xa68e72,apples:0xb84f3b,cheese:0xe2bf53,meat:0xa45b4b,bread:0xc38d47,bow:0x966d3f,crossbow:0x83705b,spear:0xb7b0a0,pike:0x8d999e,mace:0x7d858b,sword:0xc3c9c7,leatherArmor:0x8b624a,plateArmor:0x9da8ae
};
const shade=(c:number,n:number)=>[16,8,0].reduce((v,s)=>v|(Math.max(0,Math.min(255,((c>>s)&255)+n))<<s),0);
/** Render whole inventory units (fractional food is rounded up until depleted).
 * The cache and geometry use the exact same quantity representation. */
export function visibleStorageAmount(s:StorageStack):number{
 return s.amount>0?Math.min(s.maximum,Math.ceil(s.amount-1e-8)||1):0;
}
export function storageVisualKey(type:StorageType,width:number,height:number,stacks:readonly StorageStack[],inspect=false):string{
 return JSON.stringify([type,width,height,inspect,...(type==="stockpile"||inspect?stacks.filter(s=>s.amount>0).map(s=>[s.slot,s.resource,s.x,s.y,s.maximum,visibleStorageAmount(s)]):[])]);
}
function pieceFill(fraction:number,count:number,index:number):number{
 return Math.max(.00001,Math.min(1,fraction*count-index));
}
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
 // Octagonal timber logs with a lighter cut end and annual ring inset.
 const log=(x:number,y:number,length:number,r:number,z:number,c:number)=>{
  const n=8,section=Array.from({length:n},(_,i)=>({y:y+r*Math.cos((i+.5)*Math.PI*2/n),z:z+r+r*Math.sin((i+.5)*Math.PI*2/n)}));
  const l=x-length/2,R=x+length/2;
  for(let i=0;i<n;i++){
   const a=section[i]!,b=section[(i+1)%n]!,ang=(i+1)*Math.PI*2/n;
   if(Math.sin(ang)<-1e-8)continue;
   poly("wall",[point(l,a.y,a.z),point(R,a.y,a.z),point(R,b.y,b.z),point(l,b.y,b.z)],shade(c,Math.round(15*Math.sin(ang)-10*Math.cos(ang))),Math.sin(ang)>0,Math.abs(Math.cos(ang))>.01?{x:0,y:Math.sign(Math.cos(ang))}:undefined);
  }
  for(const [X,sign] of [[l,-1],[R,1]]){
   const end=shade(c,36);
   poly("detail",section.map(p=>point(X!,p.y,p.z)),end,false,{x:sign!,y:0});
   poly("detail",section.map(p=>point(X!+sign!*.03,y+(p.y-y)*.57,z+r+(p.z-z-r)*.57)),shade(end,-13),false,{x:sign!,y:0});
  }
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
 // Older saves and cramped imported maps still use aggregated resource
 // addresses. Fit those groups entirely inside marked bays for display only.
 // Never move inventory or alter their historical capacity.
 const legacyStockpile=type==="stockpile"&&width>=3&&height>=3&&stacks.some(s=>{
  if(s.slot>3)return true;const p=stockpileBayCenter(width,height,s.slot);
  return Math.hypot(s.x-origin.x-p.x,s.y-origin.y-p.y)>.01;
 });
 const visualStacks=legacyStockpile?stacks.filter(s=>s.amount>0).map((s,i,all)=>{
  const split=Math.ceil(all.length/4),slot=Math.floor(i/split),p=stockpileBayCenter(width,height,slot),bay=stockpileBaySize(width,height);
  return {...s,x:origin.x+p.x+(i%split-(split-1)/2)*bay.width*25/split,y:origin.y+p.y,scale:1/split};
 }):stacks.map(s=>({...s,scale:1}));
 for(const s of visualStacks){
  if(!(s.amount>0))continue;
  const x=s.x-origin.x,y=s.y-origin.y,color=colors[s.resource],max=Math.max(1,s.maximum),fraction=Math.min(1,visibleStorageAmount(s)/max),n=Math.max(1,Math.ceil(fraction*4));
  const bay=stockpileBaySize(width,height);
  const size=type==="stockpile"?Math.min(bay.width,bay.height)*25*.88*s.scale:Math.min(24,W*.24,D*.24);
  const a=size/2,z=floorZ,r=s.resource;
  if(r==="wood"){
   // Broad, low piles of individual round timbers, not solid tall cuboids.
   const radius=size*.084,step=radius*1.98,counts=[5,4,3],pieces=Math.max(1,Math.ceil(fraction*12));
   let placed=0;
   for(let layer=0;layer<counts.length;layer++)for(let j=0;j<counts[layer]!&&placed<pieces;j++,placed++){
    const py=y+(j-(counts[layer]!-1)/2)*step,px=x+((placed*7)%5-2)*size*.012;
    const fill=pieceFill(fraction,12,placed),length=size*(.85+(placed%3)*.035);
    log(px-(1-fill)*length/2,py,length*fill,radius,z+layer*radius*1.73,shade(color,(placed%4)*5-7));
   }
  }else if(r==="stone"||r==="iron"){
   // Small individual blocks in staggered courses, keeping the same sandstone
   // family and thin edges as the keep. Iron is flatter and darker.
   const pieces=Math.max(1,Math.ceil(fraction*24)),h=size*(r==="stone"?.105:.065);
   for(let i=0;i<pieces;i++){
    const layer=Math.floor(i/6),j=i%6,col=j%3,row=Math.floor(j/3),w=size*.285,d=size*.40;
    const px=x+(col-1)*size*.30+(layer%2?.025:-.015)*size;
    const py=y+(row-.5)*size*.43;
    const fill=pieceFill(fraction,24,i);
    box(px-(1-fill)*w/2,py,w*fill,d,z+layer*h,h*.96,shade(color,((i*13)%17)-8));
   }
  }else if(r==="beer"||r==="pitch"||r==="flour"||r==="hops"||r==="wheat"){
   for(let i=0;i<n;i++){const px=x+(i%2-.5)*a,py=y+(Math.floor(i/2)-.5)*a;const fill=pieceFill(fraction,4,i),h=size*(r==="wheat"?.48:r==="flour"?.25:.35)*(.35+.65*fill);
    cylinder(px,py,a*.47,z,h,color);
    if(r==="beer"||r==="pitch")cylinder(px,py,a*.50,z+h*.38,1,0x554b3b);
    if(r==="wheat")box(px,py,a*.15,a*.15,z+h,size*.12,0xe5cc75);
   }
  }else if(type==="granary"){
   box(x,y,size*.9,size*.8,z,2,0x8a6c45);
   for(let i=0;i<n;i++){const px=x+(i%2-.5)*a,py=y+(Math.floor(i/2)-.5)*a;cylinder(px,py,a*.40,z+2,2+5*pieceFill(fraction,4,i),color);}
  }else{
   // Weapon rack: polearms vertical, armour and blades in distinct colours.
   box(x,y,size*.9,size*.75,z,2,0x886440);
   for(let i=0;i<n;i++){const px=x+(i-1.5)*size/5;box(px,y,Math.max(1.5,size*.10),3,z+2,(r==="leatherArmor"||r==="plateArmor"?5:10)*(.35+.65*pieceFill(fraction,4,i)),color);}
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
