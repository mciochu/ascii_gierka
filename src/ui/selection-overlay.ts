import type { MapCameraTransform, WorldGrid } from "../engine/grid";
import { buildingScreenOutline, unitScreenCenter, unitSelectionRadii, type Selectable } from "../engine/selection";

const PALETTE = {
  player: {line:"#f1d89b",glow:"#d2ad64"},
  enemy: {line:"#e39284",glow:"#bc6154"},
  neutral: {line:"#c6d2d5",glow:"#849a9f"}
};

/** One pointer-transparent screen-space surface. No per-entity filters, blur
 * passes, DOM nodes or glyphs. Repaint only if selection or geometry changes. */
export class SelectionOverlay {
  private ctx:CanvasRenderingContext2D;
  private selected:readonly Selectable[]=[];
  private key="";
  private hasDrawing=false;
  constructor(private canvas:HTMLCanvasElement) {
    const ctx=canvas.getContext("2d");
    if(!ctx)throw new Error("Selection overlay canvas unavailable");
    this.ctx=ctx;
  }
  setSelection(entities:readonly Selectable[]):void {
    this.selected=entities;
    this.key="";
  }
  render(grid:WorldGrid,camera:MapCameraTransform,flattened:boolean):void {
    const width=this.canvas.clientWidth,height=this.canvas.clientHeight;
    if(!width||!height)return;
    if(!this.selected.length){
      if(this.hasDrawing){this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);this.hasDrawing=false;this.key="";}
      return;
    }
    const ratio=Math.min(window.devicePixelRatio||1,1.5,2560/Math.max(width,height));
    const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
    const resized=this.canvas.width!==w||this.canvas.height!==h;
    if(resized){this.canvas.width=w;this.canvas.height=h;this.key="";}
    const key=[w,h,camera.position.x,camera.position.y,camera.zoom,flattened,
      ...this.selected.map(e=>[e.id,e.x,e.y,e.health>0,e.team,e.footprintCol,e.footprintRow,e.footprintWidth,e.footprintHeight].join(":"))].join("|");
    if(key===this.key)return;
    this.key=key;
    const ctx=this.ctx;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    ctx.setTransform(w/width,0,0,h/height,0,0);
    ctx.lineJoin="round";ctx.lineCap="round";
    // Layered translucent strokes approximate a soft glow without GPU filters.
    const trace=(path:()=>void,color:typeof PALETTE.player):void=>{
      ctx.beginPath();path();
      for(const [size,alpha] of [[6,.055],[3.5,.14],[1.15,.88]] as const){
        ctx.lineWidth=size;ctx.globalAlpha=alpha;ctx.strokeStyle=size>2?color.glow:color.line;ctx.stroke();
      }
      ctx.globalAlpha=1;
    };
    for(const entity of this.selected){
      if(entity.health<=0)continue;
      const color=PALETTE[entity.team==="player"||entity.team==="neutral"?entity.team:"enemy"];
      if(entity.kind==="unit"){
        const p=unitScreenCenter(entity,grid,camera,flattened),{rx,ry}=unitSelectionRadii(camera.zoom);
        if(p.x+rx+4<0||p.y+ry+4<0||p.x-rx-4>width||p.y-ry-4>height)continue;
        trace(()=>ctx.ellipse(p.x,p.y,rx,ry,0,0,Math.PI*2),color);
      }else{
        const points=buildingScreenOutline(entity,grid,camera);
        if(points.every(p=>p.x< -4)||points.every(p=>p.y< -4)||points.every(p=>p.x>width+4)||points.every(p=>p.y>height+4))continue;
        trace(()=>{ctx.moveTo(points[0]!.x,points[0]!.y);for(const p of points.slice(1))ctx.lineTo(p.x,p.y);ctx.closePath();},color);
      }
    }
    this.hasDrawing=true;
  }
}
