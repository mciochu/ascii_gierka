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
}

const cameraSurfaceCache=new WeakMap<BuildingGeometrySpec,Map<number,readonly BuildingSurface[]>>();

export function cameraBuildingSurfaces(spec:BuildingGeometrySpec,flat:boolean,quarter=0):readonly BuildingSurface[]{
  if(!flat&&(!quarter||!spec.platforms.length||!keepModels.has(spec)))return spec.surfaces;
  let views=cameraSurfaceCache.get(spec);
  if(!views){views=new Map();cameraSurfaceCache.set(spec,views);}
  const key=flat?4:quarter,cached=views.get(key);
  if(cached)return cached;
  if(flat){
    const surfaces=spec.surfaces.filter(s=>s.topDown).sort((a,b)=>Math.min(...a.vertices.map(v=>v.z))-Math.min(...b.vertices.map(v=>v.z)));
    views.set(key,surfaces);return surfaces;
  }
  const surfaces:BuildingSurface[]=[];
  const addRearWall=(x:number,y:number,vertices:Point3D[],fill:number)=>{
    const normal=rotateMapVector(x,y,quarter);
    if(normal.x+normal.y>0)surfaces.push({kind:"wall",vertices,fill,stroke:0x817052,width:.55,topDown:false});
  };
  const x=spec.width/2,y=spec.depth/2,h=spec.height;
  addRearWall(-1,0,[{x:-x,y:-y,z:0},{x:-x,y,z:0},{x:-x,y,z:h},{x:-x,y:-y,z:h}],0x9c8565);
  addRearWall(0,-1,[{x:-x,y:-y,z:0},{x,y:-y,z:0},{x,y:-y,z:h},{x:-x,y:-y,z:h}],0xb9a17c);
  for(const s of spec.surfaces){
    const v=s.vertices;
    if(s.kind==="parapet"){
      const center=v.reduce((p,n)=>({x:p.x+n.x/v.length,y:p.y+n.y/v.length}),{x:0,y:0});
      const rotated=rotateMapVector(center.x/spec.width,center.y/spec.depth,quarter);
      surfaces.push({...s,foreground:rotated.x+rotated.y>0});
    }else{
      const edgeX=v.every(p=>p.x===x),edgeY=v.every(p=>p.y===y);
      if(!s.topDown&&(edgeX||edgeY)){
        const normal=rotateMapVector(edgeX?1:0,edgeY?1:0,quarter);
        if(normal.x+normal.y<0)continue;
      }
      surfaces.push(s);
    }
  }
  views.set(key,surfaces);return surfaces;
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
const keepModels=new WeakSet<BuildingGeometrySpec>();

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
  let foreground=false;
  const add=(kind:BuildingSurfaceKind,vertices:Point3D[],fill:number,topDown=false,stroke=edge,width=.55)=>surfaces.push({kind,vertices,fill,topDown,stroke,width,foreground});
  const top=(kind:BuildingSurfaceKind,x:number,y:number,X:number,Y:number,z:number,fill:number,stroke=edge,line=.55)=>add(kind,[P(x,y,z),P(X,y,z),P(X,Y,z),P(x,Y,z)],fill,true,stroke,line);
  const wallY=(kind:BuildingSurfaceKind,x:number,X:number,y:number,z:number,Z:number,fill:number,stroke=edge,line=.55)=>add(kind,[P(x,y,z),P(X,y,z),P(X,y,Z),P(x,y,Z)],fill,false,stroke,line);
  const wallX=(kind:BuildingSurfaceKind,y:number,Y:number,x:number,z:number,Z:number,fill:number,stroke=edge,line=.55)=>add(kind,[P(x,y,z),P(x,Y,z),P(x,Y,Z),P(x,y,Z)],fill,false,stroke,line);
  const shade=(color:number,amount:number)=>[16,8,0].reduce((v,shift)=>v|Math.max(0,Math.min(255,((color>>shift)&255)+amount))<<shift,0);
  const variation=(i:number,j:number,salt=0)=>((Math.imul(i+31,73)^Math.imul(j+17,137)^salt)&31)-15;
  const block=(x:number,y:number,X:number,Y:number,z:number,Z:number)=> {
    wallY("parapet",x,X,Y,z,Z,shade(front,5));wallX("parapet",y,Y,X,z,Z,shade(side,5));top("parapet",x,y,X,Y,Z,0xe3cda4);
  };
  top("foundation",l,t,r,b,0,0x897456);
  wallY("wall",l,r,b,0,h,front);
  wallX("wall",t,b,r,0,h,side);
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
        if(axis)wallX("detail",from,to,r,z,Z,color,shade(mortar,-23),.35);
        else wallY("detail",from,to,b,z,Z,color,mortar,.35);
      }
    }
  }
  // Narrow, dark arrow slits with a slightly lighter lintel.
  for(const x of [l+width*.16,r-width*.16]){
    wallY("detail",x-3,x+3,b,43,59,0x483a2b,0x8e7858);
    wallY("detail",x-4,x+4,b,59,62,shade(front,19),edge);
  }
  for(const y of [t+depth*.2,b-depth*.2]){
    wallX("detail",y-3,y+3,r,43,59,0x403326,0x776549);
    wallX("detail",y-4,y+4,r,59,62,shade(side,23),edge);
  }
  // A recessed wooden door with stone jambs, arch and iron straps.
  const entranceX=columns%2===0?-TILE_WIDTH/2:0;
  const doorHalf=Math.min(23,width*.18),doorL=entranceX-doorHalf,doorR=entranceX+doorHalf;
  add("detail",[P(doorL-5,b,0),P(doorR+5,b,0),P(doorR+5,b,29),P(entranceX+16,b,40),P(entranceX-16,b,40),P(doorL-5,b,29)],0xd6bf94,false,edge);
  add("door",[P(doorL,b,0),P(doorR,b,0),P(doorR,b,28),P(entranceX+13,b,35),P(entranceX-13,b,35),P(doorL,b,28)],0x5c4028,false,0x3f3021,.9);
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
  models.set(key,spec);keepModels.add(spec);return spec;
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
