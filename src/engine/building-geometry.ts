import {architecturalGeometry,NAVIGABLE_ARCHITECTURAL_TYPES} from "./building-models.ts";
import { ISO_PROJECTION, rotateMapVector, TILE_WIDTH, TILE_HEIGHT, worldToViewport, type WorldPoint, type MapCameraTransform } from "./grid.ts";

export type ProjectionMode = "dimetric" | "top-down";
export interface Point3D extends WorldPoint { z: number }
export type BuildingSurfaceKind = "foundation" | "wall" | "roof" | "parapet" | "detail" | "door";
export interface BuildingSurface {
  readonly kind: BuildingSurfaceKind;
  readonly vertices: readonly Point3D[];
  readonly fill: number;
  readonly stroke: number;
  readonly width: number;
  readonly topDown: boolean;
  readonly foreground?:boolean;
  /** Outward horizontal normal for a one-sided facade. Omit for two-sided details. */
  readonly normal?:WorldPoint;
  /** Centre of the whole coping/merlon, not the centre of an individual face. */
  readonly parapetAnchor?:WorldPoint;
}
export interface BuildingEntranceSpec {
  readonly approach: Point3D;
  readonly gate: Point3D;
  readonly landing: Point3D;
  readonly width: number;
}
export type BuildingHeight = number;
export interface NavigationNode3D extends Point3D { readonly platformId?:string; }
export interface PlatformConnection { readonly from:string; readonly to:string; readonly waypoints:readonly Point3D[]; }
export interface BuildingPlatformSpec {
  readonly id: string;
  readonly height: number;
  readonly cells: readonly Point3D[];
  readonly entrance: BuildingEntranceSpec;
  readonly connections?: readonly PlatformConnection[];
}
export interface BuildingGeometrySpec {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly surfaces: readonly BuildingSurface[];
  readonly platforms: readonly BuildingPlatformSpec[];
  readonly walkableFloor?:boolean;
}

const radiusCache=new WeakMap<BuildingGeometrySpec,number>();
export function buildingVisualRadius(spec:BuildingGeometrySpec):number{
 let r=radiusCache.get(spec);if(r===undefined){r=spec.surfaces.reduce((m,s)=>Math.max(m,...s.vertices.map(v=>Math.abs(v.x)+Math.abs(v.y))),Math.max(spec.width,spec.depth)/2);radiusCache.set(spec,r);}return r;
}
const boundsCache=new WeakMap<BuildingGeometrySpec,number>();
export function buildingVisualHeight(spec:BuildingGeometrySpec):number{
 let h=boundsCache.get(spec);if(h===undefined){h=spec.surfaces.reduce((z,s)=>Math.max(z,...s.vertices.map(v=>v.z)),spec.height);boundsCache.set(spec,h);}return h;
}
const cameraSurfaceCache=new WeakMap<BuildingGeometrySpec,Map<number,readonly BuildingSurface[]>>();
type ProjectedFace={surface:BuildingSurface;index:number;points:WorldPoint[];depth:number[];left:number;right:number;top:number;bottom:number;mean:number;plane?:[number,number,number]};
const cross2=(a:WorldPoint,b:WorldPoint,c:WorldPoint)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const area=(p:WorldPoint[])=>p.reduce((s,v,i)=>{const n=p[(i+1)%p.length]!;return s+v.x*n.y-v.y*n.x;},0)/2;
function faceProjection(surface:BuildingSurface,index:number,quarter:number):ProjectedFace{
 const rotated=surface.vertices.map(v=>({...rotateMapVector(v.x,v.y,quarter),z:v.z}));
 const points=rotated.map(v=>({x:(v.x-v.y)*ISO_PROJECTION.xAxis,y:(v.x+v.y)*ISO_PROJECTION.yAxis-v.z}));
 const depth=rotated.map(v=>v.x+v.y);
 let plane:ProjectedFace["plane"];
 const a=points[0]!;
 for(let i=1;i<points.length-1&&!plane;i++)for(let j=i+1;j<points.length&&!plane;j++){
  const b=points[i]!,c=points[j]!,det=cross2(a,b,c);if(Math.abs(det)<1e-8)continue;
  const u=depth[i]!-depth[0]!,v=depth[j]!-depth[0]!;
  const x=(u*(c.y-a.y)-v*(b.y-a.y))/det,y=((b.x-a.x)*v-(c.x-a.x)*u)/det;
  plane=[x,y,depth[0]!-x*a.x-y*a.y];
 }
 return {surface,index,points,depth,left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y)),mean:depth.reduce((s,d)=>s+d,0)/depth.length,plane};
}
/** Convex projected faces intersect only where the painter order matters.
 * At a shared screen point, the larger rotated x+y is closer to the camera. */
function overlap(a:WorldPoint[],b:WorldPoint[]):WorldPoint[]{
 let out=a;const sign=Math.sign(area(b));if(!sign)return [];
 for(let i=0;i<b.length&&out.length;i++){
  const p=b[i]!,q=b[(i+1)%b.length]!,input=out;out=[];
  for(let j=0;j<input.length;j++){
   const x=input[j]!,y=input[(j+1)%input.length]!,u=sign*cross2(p,q,x),v=sign*cross2(p,q,y);
   if(u>=-1e-7)out.push(x);
   if((u>=-1e-7)!==(v>=-1e-7)){const t=u/(u-v);out.push({x:x.x+(y.x-x.x)*t,y:x.y+(y.y-x.y)*t});}
  }
 }
 return out;
}
function painterOrder(surfaces:readonly BuildingSurface[],quarter:number):BuildingSurface[]{
 const faces=surfaces.map((s,i)=>faceProjection(s,i,quarter));
 const edges=faces.map(()=>[] as number[]),incoming=faces.map(()=>0);
 const edge=(a:number,b:number)=>{edges[a]!.push(b);incoming[b]!++;};
 for(let i=0;i<faces.length;i++)for(let j=i+1;j<faces.length;j++){
  const a=faces[i]!,b=faces[j]!;
  if(!a.plane||!b.plane||Math.min(a.right,b.right)-Math.max(a.left,b.left)<1e-6||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<1e-6)continue;
  const polygon=overlap(a.points,b.points);if(polygon.length<3||Math.abs(area(polygon))<1e-5)continue;
  const delta=polygon.map(p=>(a.plane![0]-b.plane![0])*p.x+(a.plane![1]-b.plane![1])*p.y+a.plane![2]-b.plane![2]);
  const min=Math.min(...delta),max=Math.max(...delta);
  if(min>=-1e-6&&max>1e-6)edge(j,i);
  else if(max<=1e-6&&min< -1e-6)edge(i,j);
  else if(Math.abs(min)<1e-6&&Math.abs(max)<1e-6)edge(i,j);
  // Intersecting faces cannot be totally ordered without polygon splitting.
  // Stable depth fallback below; authored solid primitives avoid this case.
 }
 const order=faces.map((_,i)=>i).sort((a,b)=>faces[a]!.mean-faces[b]!.mean||a-b);
 const used=new Set<number>(),result:BuildingSurface[]=[];
 while(result.length<faces.length){
  const next=order.find(i=>!used.has(i)&&incoming[i]===0)??order.find(i=>!used.has(i))!;
  used.add(next);result.push(faces[next]!.surface);
  for(const j of edges[next]!)incoming[j]!--;
 }
 return result;
}
export function cameraBuildingSurfaces(spec:BuildingGeometrySpec,flat:boolean,quarter=0):readonly BuildingSurface[]{
 quarter=((quarter%4)+4)%4;
 let views=cameraSurfaceCache.get(spec);if(!views){views=new Map();cameraSurfaceCache.set(spec,views);}
 const key=flat?4:quarter,cached=views.get(key);if(cached)return cached;
 if(flat){
  const surfaces=spec.surfaces.filter(s=>s.topDown).map(s=>s.foreground?{...s,foreground:false}:s).sort((a,b)=>Math.min(...a.vertices.map(v=>v.z))-Math.min(...b.vertices.map(v=>v.z)));
  views.set(key,surfaces);return surfaces;
 }
 const body:BuildingSurface[]=[],front:BuildingSurface[]=[];
 for(const s of spec.surfaces){
  if(s.normal){const n=rotateMapVector(s.normal.x,s.normal.y,quarter);if(n.x+n.y<=1e-8)continue;}
  const anchor=s.parapetAnchor;
  const near=anchor&&rotateMapVector(anchor.x/spec.width,anchor.y/spec.depth,quarter);
  const foreground=!!(spec.platforms.length&&near&&near.x+near.y>1e-8);
  (foreground?front:body).push(s.foreground===foreground?s:{...s,foreground});
 }
 const result=[...painterOrder(body,quarter),...painterOrder(front,quarter)];
 views.set(key,result);return result;
}

/** Project a true spatial point, independently of the camera's world axes. */
export function projectSpatialPoint(point: Point3D, camera: MapCameraTransform): WorldPoint {
  const p = worldToViewport(point, camera);
  return {x:p.x,y:p.y-(camera.flat?0:point.z*(Number.isFinite(camera.zoom)&&camera.zoom>0?camera.zoom:1))};
}
/** Inverse camera basis for Pixi vertices inside the already projected world root. */
export function spatialPointOnCameraPlane(point: Point3D, mode: ProjectionMode,quarter=0): WorldPoint {
  if(mode==="top-down")return {x:point.x,y:point.y};
  const displacement=point.z/(2*ISO_PROJECTION.yAxis);
  const lift=rotateMapVector(displacement,displacement,-quarter);
  return {x:point.x-lift.x,y:point.y-lift.y};
}

export const KEEP_FOOTPRINT = Object.freeze({width:8,height:8});
export const KEEP_HEIGHT = 75;
export const KEEP_PARAPET_HEIGHT = 12;
const models = new Map<string,BuildingGeometrySpec>();

/** One shared spatial model; older saves can pass their recorded footprint. */
export function keepGeometry(columns:number=KEEP_FOOTPRINT.width, rows:number=KEEP_FOOTPRINT.height, enemy=false): BuildingGeometrySpec {
  const key=columns+":"+rows+":"+enemy;
  const cached=models.get(key);if(cached)return cached;
  const width=columns*TILE_WIDTH,depth=rows*TILE_HEIGHT,h=KEEP_HEIGHT;
  const l=-width/2,r=width/2,t=-depth/2,b=depth/2;
  const surfaces:BuildingSurface[]=[];
  const P=(x:number,y:number,z:number):Point3D=>({x,y,z});
  // Warm sandstone, darker eastern face and sunlit paving. All masonry
  // is deterministic, cached vector geometry (no sprites or image textures).
  const edge=0x817052, mortar=0xa99776, roof=0xd4c19b, front=0xb9a17c, side=0x9c8565;
  let foreground=false,parapetAnchor:WorldPoint|undefined;
  const add=(kind:BuildingSurfaceKind,vertices:Point3D[],fill:number,topDown=false,stroke=edge,width=.55,normal?:WorldPoint)=>surfaces.push({kind,vertices,fill,topDown,stroke,width,foreground,normal,parapetAnchor});
  const top=(kind:BuildingSurfaceKind,x:number,y:number,X:number,Y:number,z:number,fill:number,stroke=edge,line=.55)=>add(kind,[P(x,y,z),P(X,y,z),P(X,Y,z),P(x,Y,z)],fill,true,stroke,line);
  const wallY=(kind:BuildingSurfaceKind,x:number,X:number,y:number,z:number,Z:number,fill:number,stroke=edge,line=.55,sign=1)=>add(kind,[P(x,y,z),P(X,y,z),P(X,y,Z),P(x,y,Z)],fill,false,stroke,line,{x:0,y:sign});
  const wallX=(kind:BuildingSurfaceKind,y:number,Y:number,x:number,z:number,Z:number,fill:number,stroke=edge,line=.55,sign=1)=>add(kind,[P(x,y,z),P(x,Y,z),P(x,Y,Z),P(x,y,Z)],fill,false,stroke,line,{x:sign,y:0});
  const shade=(color:number,amount:number)=>[16,8,0].reduce((v,shift)=>v|Math.max(0,Math.min(255,((color>>shift)&255)+amount))<<shift,0);
  const variation=(i:number,j:number,salt=0)=>((Math.imul(i+31,73)^Math.imul(j+17,137)^salt)&31)-15;
  const block=(x:number,y:number,X:number,Y:number,z:number,Z:number)=> {
    parapetAnchor={x:(x+X)/2,y:(y+Y)/2};
    wallY("parapet",x,X,Y,z,Z,shade(front,5));wallY("parapet",x,X,y,z,Z,shade(front,5),edge,.55,-1);
    wallX("parapet",y,Y,X,z,Z,shade(side,5));wallX("parapet",y,Y,x,z,Z,shade(side,5),edge,.55,-1);top("parapet",x,y,X,Y,Z,0xe3cda4);parapetAnchor=undefined;
  };
  top("foundation",l,t,r,b,0,0x897456);
  wallY("wall",l,r,b,0,h,front);
  wallX("wall",t,b,r,0,h,side);
  wallY("wall",l,r,t,0,h,front,edge,.55,-1);wallX("wall",t,b,l,0,h,side,edge,.55,-1);
  // Alternating courses of dressed stone. Joints stay inside the footprint.
  for(let course=0;course<6;course++){
    const z=course*h/6,Z=(course+1)*h/6;
    for(const [lo,hi,axis] of [[l,r,0],[t,b,1]]){
      const step=25,offset=course%2?step/2:0;
      let j=0;
      for(let pos=lo-offset;pos<hi;pos+=step,j++){
        const from=Math.max(lo,pos),to=Math.min(hi,pos+step);
        if(to<=from)continue;
        const color=shade(axis?side:front,variation(course,j,axis*19));
        if(axis){wallX("detail",from,to,r,z,Z,color,shade(mortar,-23),.35);wallX("detail",from,to,l,z,Z,color,shade(mortar,-23),.35,-1);}
        else{wallY("detail",from,to,b,z,Z,color,mortar,.35);wallY("detail",from,to,t,z,Z,color,mortar,.35,-1);}
      }
    }
  }
  // Narrow, dark arrow slits with a slightly lighter lintel.
  for(const x of [l+width*.16,r-width*.16]){
    wallY("detail",x-3,x+3,b,43,59,0x483a2b,0x8e7858);
    wallY("detail",x-4,x+4,b,59,62,shade(front,19),edge);
    wallY("detail",x-3,x+3,t,43,59,0x483a2b,0x8e7858,.55,-1);wallY("detail",x-4,x+4,t,59,62,shade(front,19),edge,.55,-1);
  }
  for(const y of [t+depth*.2,b-depth*.2]){
    wallX("detail",y-3,y+3,r,43,59,0x403326,0x776549);
    wallX("detail",y-4,y+4,r,59,62,shade(side,23),edge);
    wallX("detail",y-3,y+3,l,43,59,0x403326,0x776549,.55,-1);wallX("detail",y-4,y+4,l,59,62,shade(side,23),edge,.55,-1);
  }
  // A recessed wooden door with stone jambs, arch and iron straps.
  const entranceX=columns%2===0?-TILE_WIDTH/2:0;
  const doorHalf=Math.min(23,width*.18),doorL=entranceX-doorHalf,doorR=entranceX+doorHalf;
  add("detail",[P(doorL-5,b,0),P(doorR+5,b,0),P(doorR+5,b,29),P(entranceX+16,b,40),P(entranceX-16,b,40),P(doorL-5,b,29)],0xd6bf94,false,edge,.55,{x:0,y:1});
  add("door",[P(doorL,b,0),P(doorR,b,0),P(doorR,b,28),P(entranceX+13,b,35),P(entranceX-13,b,35),P(doorL,b,28)],0x5c4028,false,0x3f3021,.9,{x:0,y:1});
  for(let i=1;i<6;i++){
    const x=doorL+(doorR-doorL)*i/6;
    wallY("detail",x-.35,x+.35,b,1,27,0x3e2d20,0x3e2d20,.15);
  }
  for(const z of [8,23])wallY("detail",doorL+2,doorR-2,b,z,z+2,0x302d28,0x302d28,.2);
  wallY("detail",entranceX+doorHalf*.4,entranceX+doorHalf*.4+3,b,14,17,0xbfa06a,0x4a3c28,.35);
  top("roof",l,t,r,b,h,roof);
  // Continuous paved rooftop, no stairwell, opening or staircase.
  for(let y=t+10,i=0;y<b-10;y+=20,i++){
    for(let x=l+10-(i%2)*10,j=0;x<r-10;x+=20,j++){
      const X=Math.max(l+10,x),Y=Math.min(r-10,x+20);
      if(Y>X)top("detail",X,y,Y,Math.min(b-10,y+20),h,shade(roof,variation(i,j,7)),0xb8a584,.28);
    }
  }
  const p=9,merlon=15,parapetBase=4;
  // Low continuous coping, with solid corner crenels and a regular rhythm.
  block(l,t,r,t+p,h,h+parapetBase);
  block(l,t+p,l+p,b-p,h,h+parapetBase);
  const merlons=(lo:number,hi:number,draw:(a:number,b:number)=>void)=>{
    const count=Math.max(2,Math.round((hi-lo)/25)),gap=(hi-lo-merlon)/(count-1);
    for(let i=0;i<count;i++){const a=lo+gap*i;draw(a,a+merlon);}
  };
  merlons(l,r,(x,X)=>block(x,t,X,t+p,h+parapetBase,h+KEEP_PARAPET_HEIGHT));
  merlons(t+p,b-p,(y,Y)=>block(l,y,l+p,Y,h+parapetBase,h+KEEP_PARAPET_HEIGHT));
  foreground=true;
  block(r-p,t+p,r,b-p,h,h+parapetBase);
  block(l,b-p,r,b,h,h+parapetBase);
  merlons(t+p,b-p,(y,Y)=>block(r-p,y,r,Y,h+parapetBase,h+KEEP_PARAPET_HEIGHT));
  merlons(l,r,(x,X)=>block(x,b-p,X,b,h+parapetBase,h+KEEP_PARAPET_HEIGHT));
  const cells:Point3D[]=[];
  for(let row=1;row<rows-1;row++)for(let col=1;col<columns-1;col++)cells.push(P(l+(col+.5)*TILE_WIDTH,t+(row+.5)*TILE_HEIGHT,h));
  // The door is directly aligned with the reserved roof arrival cell.
  const spec:BuildingGeometrySpec={width,depth,height:h,surfaces,platforms:[{id:"roof",height:h,cells,entrance:{width:doorHalf*2,approach:P(entranceX,b+TILE_HEIGHT/2,0),gate:P(entranceX,b,0),landing:P(entranceX,b-1.5*TILE_HEIGHT,h)}}]};
  models.set(key,spec);return spec;
}

/** A single catalogue is shared by simulation, selection and rendering. Adding
 * a spatial building starts with a model factory, not a second pathfinding system. */
export interface BuildingVisualSpec {
  readonly type:string;
  readonly geometry:(columns?:number,rows?:number,enemy?:boolean)=>BuildingGeometrySpec;
}
export const SPATIAL_BUILDING_VISUALS:Readonly<Record<string,BuildingVisualSpec>>=Object.freeze({
  keep:{type:"keep",geometry:keepGeometry}
});
export function spatialBuildingGeometry(type:string|undefined,columns?:number,rows?:number,enemy=false,open=false,crenellated=false):BuildingGeometrySpec|undefined{
  const visual=type&&Object.hasOwn(SPATIAL_BUILDING_VISUALS,type)?SPATIAL_BUILDING_VISUALS[type]:undefined;
  if(visual)return visual.geometry(columns,rows,enemy);
  if(!type||!NAVIGABLE_ARCHITECTURAL_TYPES.has(type))return undefined;
  const model=architecturalGeometry(type,columns??1,rows??1,open,crenellated);
  return model?.platforms.length?model:undefined;
}

/** Screen-space fit for a spatial model, used only when resetting the camera
 * on a viewport too short to show the full structure at normal scale. */
export function fitBuildingProjection(model:BuildingGeometrySpec,viewport:{width:number;height:number},flat:boolean,baseRise=0,minZoom=.15):{zoom:number;center:WorldPoint}|undefined{
  const camera={position:{x:0,y:0},pivot:{x:0,y:0},zoom:1,flat};
  const points=model.surfaces.filter(s=>!flat||s.topDown).flatMap(s=>s.vertices.map(v=>projectSpatialPoint({...v,z:v.z+baseRise},camera)));
  if(!points.length||viewport.width<=0||viewport.height<=0)return;
  const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x));
  const top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
  // Do not change the usual 100% camera on full-sized screens.
  if(right-left+24<=viewport.width&&bottom-top+24<=viewport.height)return;
  const zoom=Math.max(minZoom,Math.min(1,(viewport.width-16)/(right-left),(viewport.height-16)/(bottom-top)));
  return {zoom,center:{x:(left+right)*zoom/2,y:(top+bottom)*zoom/2}};
}
