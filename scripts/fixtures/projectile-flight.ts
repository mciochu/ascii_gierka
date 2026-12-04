import {Application,Container} from "pixi.js";
import {createWorld} from "../../src/engine/world.ts";
import {createWorldGrid,ISO_PROJECTION,worldToViewport} from "../../src/engine/grid.ts";
import {RANGED_CLASSES} from "../../src/engine/unit-ai.ts";
import {projectileKind,projectileLaunchPoint,projectileImpactPoint,projectileArc,ballisticPointAt} from "../../src/engine/projectiles.ts";
import type {MatchSnapshot} from "../../src/engine/game-definitions.ts";
import {SessionWorld} from "../../src/rendering/session-world.ts";
const app=new Application();await app.init({width:1200,height:900,background:0x151b20,antialias:true,resolution:1});document.body.appendChild(app.canvas);
const root=new Container(),grid=createWorldGrid(32);for(const t of grid.tiles)t.elevation=0;
app.stage.addChild(root);
const world=createWorld(root,grid,[]),view=new SessionWorld(world);
world.layers.terrain.visible=false;world.layers.details.visible=false;world.surface.root.visible=false;world.surface.foundations.visible=false;
const specs=[...RANGED_CLASSES].map((unitClass,i)=>{
 const unit={kind:"unit",unitClass,x:100+i%2*100,y:140+i*65,heightZ:i%3===0?75:0};
 const target={kind:"unit",x:450+i%2*100,y:190+i*65,heightZ:i%3===1?108:0};
 const kind=projectileKind(unitClass),start=projectileLaunchPoint(grid,unit,kind),end=projectileImpactPoint(grid,start,target);
 return {id:"p"+i,kind,incendiary:unitClass==="fire-throwers",start,end,arc:projectileArc(kind,start,end)};
});
const snapshot=(progress:number)=>({paused:false,self:0,players:[{}],entities:[],projectiles:specs.map(s=>({id:s.id,kind:s.kind,incendiary:s.incendiary,angle:0,progress,worldZ:ballisticPointAt(s.start,s.end,s.arc,progress).z,...ballisticPointAt(s.start,s.end,s.arc,progress)}))} as unknown as MatchSnapshot);
const near=(a:number,b:number)=>Math.abs(a-b)<.0001;
function verifyQuarter(quarter:number,flat=false){
 view.reset();root.position.set(600,450);root.pivot.set(375,375);root.rotation=flat?quarter*Math.PI/2:ISO_PROJECTION.rotation+quarter*Math.PI/2;
 const skew=quarter%2?-ISO_PROJECTION.skew:ISO_PROJECTION.skew;root.skew.set(flat?0:skew,flat?0:skew);root.scale.set(flat?1:ISO_PROJECTION.baseScale);
 world.setFlattened(flat);world.setCameraQuarter(quarter);
 view.apply(snapshot(.1));view.interpolate(.1,flat,quarter);
 view.apply(snapshot(.7));
 // TypeScript private is deliberately inspected here in the browser regression.
 const shots=(view as unknown as {shots:Map<string,{interval:number;current:{x:number;y:number;z:number};art:import("pixi.js").Graphics}>}).shots;
 const duration=shots.values().next().value!.interval;
 view.interpolate(duration/2,flat,quarter);app.render();
 const camera={position:{x:600,y:450},pivot:{x:375,y:375},zoom:1,flat,quarter};
 for(const s of specs){
  const shot=shots.get(s.id)!,expected=ballisticPointAt(s.start,s.end,s.arc,.4);
  if(!near(shot.current.z,expected.z))throw Error("wrong height "+s.kind);
  const a=shot.art.toGlobal({x:0,y:0}),b=shot.art.toGlobal({x:1,y:0}),screen=worldToViewport(expected,camera);screen.y-=flat?0:expected.z;
  if(!near(a.x,screen.x)||!near(a.y,screen.y))throw Error("wrong projection "+s.kind+" "+JSON.stringify({a,screen}));
  const next=worldToViewport({x:expected.x+expected.vx,y:expected.y+expected.vy},camera);next.y-=flat?0:expected.z+expected.vz;
  const dx=next.x-screen.x,dy=next.y-screen.y;
  if(Math.abs((b.x-a.x)*dy-(b.y-a.y)*dx)>1e-4||(b.x-a.x)*dx+(b.y-a.y)*dy<=0)throw Error("wrong arrow bearing "+s.kind);
 }
 view.apply({...snapshot(.7),paused:true});view.interpolate(.1,flat,quarter);
 for(const s of specs)if(!near(shots.get(s.id)!.current.z,ballisticPointAt(s.start,s.end,s.arc,.7).z))throw Error("pause drift");
 return specs.length;
}
Object.assign(window,{verifyQuarter,projectileReady:true});
