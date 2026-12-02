import { ISO_PROJECTION, TILE_WIDTH, TILE_HEIGHT, worldToViewport, type WorldPoint, type MapCameraTransform } from "./grid.ts";

export type ProjectionMode = "dimetric" | "top-down";
export interface Point3D extends WorldPoint { z: number }
export type BuildingSurfaceKind = "foundation" | "wall" | "roof" | "parapet" | "detail";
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
  readonly stairs: readonly Point3D[];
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

/** Project a true spatial point, independently of the camera's world axes. */
export function projectSpatialPoint(point: Point3D, camera: MapCameraTransform): WorldPoint {
  const p = worldToViewport(point, camera);
  return {x:p.x,y:p.y-(camera.flat?0:point.z*(Number.isFinite(camera.zoom)&&camera.zoom>0?camera.zoom:1))};
}
/** Inverse camera basis for Pixi vertices inside the already projected world root. */
export function spatialPointOnCameraPlane(point: Point3D, mode: ProjectionMode): WorldPoint {
  if(mode==="top-down")return {x:point.x,y:point.y};
  const displacement=point.z/(2*ISO_PROJECTION.yAxis);
  return {x:point.x-displacement,y:point.y-displacement};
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
  const edge=0xa0aaa1, detail=0x65736c, roof=0x303b36, front=0x202c27, side=0x17221e;
  let foreground=false;
  const add=(kind:BuildingSurfaceKind,vertices:Point3D[],fill:number,topDown=false,stroke=edge,width=0.85)=>surfaces.push({kind,vertices,fill,topDown,stroke,width,foreground});
  const top=(kind:BuildingSurfaceKind,x:number,y:number,X:number,Y:number,z:number,fill:number,stroke=edge)=>add(kind,[P(x,y,z),P(X,y,z),P(X,Y,z),P(x,Y,z)],fill,true,stroke);
  const wallY=(kind:BuildingSurfaceKind,x:number,X:number,y:number,z:number,Z:number,fill:number,stroke=edge)=>add(kind,[P(x,y,z),P(X,y,z),P(X,y,Z),P(x,y,Z)],fill,false,stroke);
  const wallX=(kind:BuildingSurfaceKind,y:number,Y:number,x:number,z:number,Z:number,fill:number,stroke=edge)=>add(kind,[P(x,y,z),P(x,Y,z),P(x,Y,Z),P(x,y,Z)],fill,false,stroke);
  const block=(x:number,y:number,X:number,Y:number,z:number,Z:number)=>{
    wallY("parapet",x,X,Y,z,Z,front);wallX("parapet",y,Y,X,z,Z,side);top("parapet",x,y,X,Y,Z,0x414d45);
  };
  top("foundation",l,t,r,b,0,0x121c18);
  wallY("wall",l,r,b,0,h,front);
  wallX("wall",t,b,r,0,h,side);
  for(const z of [20,42,63]){
    wallY("detail",l,r,b,z,z+0.65,detail,detail);
    wallX("detail",t,b,r,z,z+0.65,detail,detail);
  }
  for(const x of [l+width*.15,l+width*.35,r-width*.35,r-width*.15]){
    wallY("detail",x-2,x+2,b,49,61,0x080f0c,detail);
  }
  for(const y of [t+depth*.2,t+depth*.4,b-depth*.4,b-depth*.2]){
    wallX("detail",y-2,y+2,r,49,61,0x080f0c,detail);
  }
  // Gate, lintel and a single faction banner on the front elevation.
  wallY("detail",-25,25,b,0,33,0x090e0c,edge);
  wallY("detail",-28,28,b,33,38,0x39463d);
  add("detail",[P(-10,b,68),P(10,b,68),P(10,b,44),P(0,b,38),P(-10,b,44)],enemy?0xc47667:0xd8bc80,false,detail);
  top("roof",l,t,r,b,h,roof);
  top("detail",l+12,t+12,r-12,b-12,h,0x35423a,detail);
  const p=9,merlon=12;
  // Rear parapets first; front parapets last.
  for(let x=l;x+merlon<=r;x+=24)block(x,t,x+merlon,t+p,h,h+KEEP_PARAPET_HEIGHT);
  for(let y=t+p;y+merlon<=b-p;y+=24)block(l,y,l+p,y+merlon,h,h+KEEP_PARAPET_HEIGHT);
  // A two-cell opening leads from the stair landing onto the usable roof.
  top("detail",-25,b-50,25,b-10,h,0x202d27,detail);
  for(let i=1;i<5;i++)top("detail",-25,b-50+i*8,25,b-49+i*8,h,detail,detail);
  foreground=true;
  for(let y=t+p;y+merlon<=b-p;y+=24)block(r-p,y,r,y+merlon,h,h+KEEP_PARAPET_HEIGHT);
  for(let x=l;x+merlon<=r;x+=24)if(x+merlon<=-25||x>=25)block(x,b-p,x+merlon,b,h,h+KEEP_PARAPET_HEIGHT);
  const cells:Point3D[]=[];
  for(let row=1;row<rows-1;row++)for(let col=1;col<columns-1;col++)cells.push(P(l+(col+.5)*TILE_WIDTH,t+(row+.5)*TILE_HEIGHT,h));
  const stairX=columns%2===0?-TILE_WIDTH/2:0;
  const spec:BuildingGeometrySpec={width,depth,height:h,surfaces,platforms:[{id:"roof",height:h,cells,entrance:{width:50,approach:P(stairX,b+TILE_HEIGHT/2,0),gate:P(stairX,b,0),stairs:[P(stairX,b-10,0),P(stairX,b-25,h/2),P(stairX,b-1.5*TILE_HEIGHT,h)]}}]};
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
export function spatialBuildingGeometry(type:string|undefined,columns?:number,rows?:number,enemy=false):BuildingGeometrySpec|undefined{
  const visual=type&&Object.hasOwn(SPATIAL_BUILDING_VISUALS,type)?SPATIAL_BUILDING_VISUALS[type]:undefined;
  return visual?.geometry(columns,rows,enemy);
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
