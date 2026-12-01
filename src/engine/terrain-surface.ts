import { CanvasSource, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { WorldGrid } from "./grid";
import type { GameEntity } from "./world";
import { rasterTerrainRegion, surfaceResolution, SURFACE_CHUNK, type SurfaceRegion } from "./terrain-texture";

interface Chunk { region:SurfaceRegion; canvas:HTMLCanvasElement; source:CanvasSource; sprite:Sprite }
export class TerrainSurface {
  readonly root=new Container();
  readonly foundations=new Graphics();
  private chunks:Chunk[]=[];
  private dirty=new Set<Chunk>();
  private previous:string[]=[];
  private foundationKey="";
  private res:number;
  constructor(private grid:WorldGrid){
    this.root.label="Static textured terrain";
    this.root.eventMode="none";this.root.zIndex=-100;
    this.foundations.label="Building foundations";
    this.foundations.eventMode="none";
    this.res=surfaceResolution(grid);
    this.previous=grid.tiles.map(t=>t.terrain);
    for(let row=0;row<grid.rows;row+=SURFACE_CHUNK)for(let col=0;col<grid.columns;col+=SURFACE_CHUNK){
      const region={col,row,columns:Math.min(SURFACE_CHUNK,grid.columns-col),rows:Math.min(SURFACE_CHUNK,grid.rows-row)};
      const canvas=document.createElement("canvas");
      canvas.width=region.columns*this.res;canvas.height=region.rows*this.res;
      const source=new CanvasSource({resource:canvas,scaleMode:"linear"});
      const sprite=new Sprite(new Texture({source}));
      sprite.position.set(col*grid.tileWidth,row*grid.tileHeight);
      sprite.width=region.columns*grid.tileWidth;sprite.height=region.rows*grid.tileHeight;
      sprite.eventMode="none";
      const chunk={region,canvas,source,sprite};
      this.chunks.push(chunk);this.root.addChild(sprite);this.paint(chunk);
    }
  }
  private paint(chunk:Chunk):void{
    const ctx=chunk.canvas.getContext("2d");if(!ctx)return;
    const image=ctx.createImageData(chunk.canvas.width,chunk.canvas.height);
    image.data.set(rasterTerrainRegion(this.grid,chunk.region,this.res));
    ctx.putImageData(image,0,0);
    chunk.source.update();
  }
  /** Called only by terrain mutation events, never by the render ticker. */
  invalidateTerrain():void{
    for(let i=0;i<this.previous.length;i++){
      const t=this.grid.tiles[i]!;
      if(this.previous[i]===t.terrain)continue;
      this.previous[i]=t.terrain;
      for(const chunk of this.chunks){
        const p=chunk.region;
        if(t.col>=p.col-1&&t.col<=p.col+p.columns&&t.row>=p.row-1&&t.row<=p.row+p.rows)this.dirty.add(chunk);
      }
    }
  }
  refresh(entities:readonly GameEntity[]):void{
    for(const chunk of this.dirty)this.paint(chunk);
    this.dirty.clear();
    const buildings=entities.filter(e=>e.kind==="building"&&e.health>0&&e.footprintWidth&&e.footprintHeight&&e.footprintCol!==undefined&&e.footprintRow!==undefined);
    const key=buildings.map(e=>[e.id,e.team,e.footprintCol,e.footprintRow,e.footprintWidth,e.footprintHeight].join(":")).join("|");
    if(key===this.foundationKey)return;
    this.foundationKey=key;this.foundations.clear();
    for(const e of buildings){
      const x=e.footprintCol!*this.grid.tileWidth,y=e.footprintRow!*this.grid.tileHeight;
      const w=e.footprintWidth!*this.grid.tileWidth,h=e.footprintHeight!*this.grid.tileHeight;
      this.foundations.rect(x+.6,y+.6,w-1.2,h-1.2).fill({color:0x10120f,alpha:.96});
      const color=e.team==="enemy"?0xa1645b:e.team==="player"?0xa18b58:0x727968;
      const n=Math.min(9,w/4,h/4);
      this.foundations.moveTo(x+.8,y+n).lineTo(x+.8,y+.8).lineTo(x+n,y+.8)
        .moveTo(x+w-n,y+h-.8).lineTo(x+w-.8,y+h-.8).lineTo(x+w-.8,y+h-n)
        .stroke({color,alpha:.65,width:1.5});
    }
  }
  setAppearance(intensity:number,tactical:boolean):void{
    this.root.alpha=(intensity/100)*(tactical?.10:1);
    this.root.visible=intensity>0;
    this.foundations.alpha=tactical?.45:1;
  }
  destroy():void{
    this.root.destroy({children:true,texture:true,textureSource:true});
    this.foundations.destroy();
    this.chunks=[];this.dirty.clear();
  }
}
