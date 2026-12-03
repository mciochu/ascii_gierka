import {Application,Container,Text} from "pixi.js";
import {keepGeometry} from "../../src/engine/building-geometry.ts";
import {architecturalGeometry} from "../../src/engine/building-models.ts";
import {drawVectorGeometry,setVectorKeepProjection} from "../../src/engine/vector-keep.ts";
import {ISO_PROJECTION} from "../../src/engine/grid.ts";
const app=new Application();
await app.init({width:1320,height:940,background:0x151b20,antialias:true,resolution:1});
document.body.appendChild(app.canvas);
const models=[["keep",8],["watchtower",3],["tower-square",6],["tower-round",6],["wall-high",1],["gate-large",1],["stairs",1],["mill",3],["hovel",4],["church",9],["market",5],["bakery",4]] as const;
const entries=models.map(([id,n],i)=>{
 const m=id==="keep"?keepGeometry():architecturalGeometry(id,n,n)!;
 const x=(i%4)*330+165,y=Math.floor(i/4)*310+205;
 const parent=new Container(),world=new Container(),body=new Container();
 parent.position.set(x,y);parent.addChild(world);world.addChild(body);app.stage.addChild(parent);
 drawVectorGeometry(body,m,id);
 const label=new Text({text:id,style:{fill:0xcbd5d8,fontSize:15}});label.anchor.set(.5,0);label.position.set(x,y+94);app.stage.addChild(label);
 return {world,body};
});
function renderQuarter(q:number,flat=false){
 for(const {world,body} of entries){
  world.rotation=flat?q*Math.PI/2:ISO_PROJECTION.rotation+q*Math.PI/2;
  const skew=q%2?-ISO_PROJECTION.skew:ISO_PROJECTION.skew;
  world.skew.set(flat?0:skew,flat?0:skew);world.scale.set(flat?.8:ISO_PROJECTION.baseScale*.8);
  setVectorKeepProjection(body,flat,0,q);
 }
 app.render();
}
Object.assign(window,{renderQuarter,architectureReady:true});renderQuarter(0);
