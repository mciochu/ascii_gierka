export const INPUT_LIMITS=Object.freeze({mouseDrag:4,touchDrag:10,touchHold:350,doubleTap:300,doubleDistance:24,contextHold:250,edge:24});
export type InputSettings={profile:"classic"|"modern";wheel:"zoom"|"bookmarks";edgeScroll:boolean;cameraSpeed:number;touchHold:number;zoomSpeed:number};
export const DEFAULT_INPUT:InputSettings={profile:"classic",wheel:"zoom",edgeScroll:true,cameraSpeed:1,touchHold:350,zoomSpeed:1};
export function normalizeInput(raw:unknown):InputSettings{
 const r=(raw&&typeof raw==="object"?raw:{}) as Partial<InputSettings>;
 const number=(v:unknown,d:number,min:number,max:number)=>typeof v==="number"&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):d;
 return {profile:r.profile==="modern"?"modern":"classic",wheel:r.wheel==="bookmarks"?"bookmarks":"zoom",edgeScroll:r.edgeScroll!==false,cameraSpeed:number(r.cameraSpeed,1,.25,3),touchHold:number(r.touchHold,350,200,1000),zoomSpeed:number(r.zoomSpeed,1,.25,3)};
}
export type XY={x:number;y:number};
export type TouchIntent="pending"|"pan"|"select"|"build"|"multi";
export function classifyTouch(current:TouchIntent,distance:number,elapsed:number,build:boolean,explicitSelect:boolean,hold:number=INPUT_LIMITS.touchHold):TouchIntent{
 if(current!=="pending")return current;
 if(distance<INPUT_LIMITS.touchDrag)return current;
 if(build)return "build";
 return explicitSelect||elapsed>=hold?"select":"pan";
}
export class TouchPair{
 private points=new Map<number,XY>();
 private suppressed=false;
 get count(){return this.points.size;}
 get suppressTap(){return this.suppressed;}
 down(id:number,p:XY){if(!this.points.size)this.suppressed=false;this.points.set(id,p);if(this.points.size>1)this.suppressed=true;}
 move(id:number,p:XY){
  if(!this.points.has(id))return;
  const before=this.geometry();this.points.set(id,p);const after=this.geometry();
  if(!before||!after)return;
  return {from:before.center,to:after.center,scale:before.distance>1?after.distance/before.distance:1};
 }
 up(id:number){this.points.delete(id);}
 clear(){this.points.clear();this.suppressed=false;}
 private geometry(){const [a,b]=this.points.values();if(!a||!b)return;return {center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(a.x-b.x,a.y-b.y)};}
}
export function edgeStrength(position:number,min:number,max:number,edge:number=INPUT_LIMITS.edge):number{
 if(position<min||position>max)return 0;
 return position<min+edge?1-(position-min)/edge:position>max-edge?-1+(max-position)/edge:0;
}
export function isDoubleTap(a:{id:string;at:number;x:number;y:number}|null,b:{id:string;at:number;x:number;y:number}):boolean{
 return !!a&&a.id===b.id&&b.at-a.at<=INPUT_LIMITS.doubleTap&&Math.hypot(a.x-b.x,a.y-b.y)<=INPUT_LIMITS.doubleDistance;
}
