import type { TerrainKind, WorldGrid } from "./grid.ts";

/** Dark, desaturated ground colours; glyphs retain their authored hues. */
export const SURFACE_PALETTE: Record<TerrainKind, readonly [number,number,number]> = {
  sand:[28,24,17], oasis:[27,43,17], forest:[15,32,20], water:[9,31,37],
  hill:[39,33,23], cliff:[35,34,41], rock:[31,33,35], stone:[40,40,33],
  iron:[43,28,19], tar:[25,21,30], gravel:[37,31,23], pebbles:[39,35,28],
  scrub:[33,35,18], "thick-scrub":[26,38,18], beach:[46,36,22], dunes:[39,30,17],
  ford:[22,42,42], marsh:[23,37,28], moat:[8,27,34], "moat-plan":[26,27,20]
};
export const SURFACE_CHUNK = 40;
export interface SurfaceRegion { col:number; row:number; columns:number; rows:number }
export function surfaceResolution(grid:Pick<WorldGrid,"columns"|"rows">):number {
  return Math.max(2, Math.min(12, Math.floor(2400/Math.max(grid.columns,grid.rows))));
}
function random(x:number,y:number,seed:number):number {
  let n=(Math.imul(x,374761393)^Math.imul(y,668265263)^seed)|0;
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967295;
}
function noise(x:number,y:number,scale:number,seed:number):number {
  const xx=x/scale,yy=y/scale,ix=Math.floor(xx),iy=Math.floor(yy);
  const a=xx-ix,b=yy-iy,u=a*a*(3-2*a),v=b*b*(3-2*b);
  const l=random(ix,iy,seed)*(1-u)+random(ix+1,iy,seed)*u;
  const r=random(ix,iy+1,seed)*(1-u)+random(ix+1,iy+1,seed)*u;
  return l*(1-v)+r*v;
}
const wet=(t:TerrainKind)=>t==="water"||t==="moat"||t==="ford";
const clamp=(v:number)=>Math.max(0,Math.min(255,Math.round(v)));
/** World-anchored, deterministic multi-scale noise. No animation, no asset
 * downloads and no change to simulation geometry. Chunk edges sample the
 * same global coordinates, so the texture has no repeating tile pattern. */
export function rasterTerrainRegion(grid:WorldGrid,region:SurfaceRegion,res=surfaceResolution(grid)):Uint8ClampedArray {
  const w=region.columns*res,h=region.rows*res, pixels=new Uint8ClampedArray(w*h*4);
  const get=(x:number,y:number)=>grid.tiles[Math.max(0,Math.min(grid.rows-1,y))*grid.columns+Math.max(0,Math.min(grid.columns-1,x))]!;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const px=region.col*res+x,py=region.row*res+y,cx=(px+.5)/res,cy=(py+.5)/res;
    const c=Math.floor(cx),r=Math.floor(cy),tile=get(c,r),kind=tile.terrain;
    const water=wet(kind),base=SURFACE_PALETTE[kind];
    const nx=Math.floor(cx-.5),ny=Math.floor(cy-.5);
    const fx=cx-.5-nx,fy=cy-.5-ny;
    let red=base[0],green=base[1],blue=base[2];
    // Soften transitions between neighbouring dry soil types, but preserve
    // the true boundary of walkable land and water.
    const blend=(col:number,row:number,weight:number)=>{
      const other=get(col,row).terrain;
      if(other===kind||wet(other)!==water)return;
      const p=SURFACE_PALETTE[other],a=weight*.6;
      red+=(p[0]-base[0])*a;green+=(p[1]-base[1])*a;blue+=(p[2]-base[2])*a;
    };
    blend(nx,ny,(1-fx)*(1-fy));blend(nx+1,ny,fx*(1-fy));
    blend(nx,ny+1,(1-fx)*fy);blend(nx+1,ny+1,fx*fy);
    const broad=noise(px,py,res*5,731)-.5,medium=noise(px,py,res*.75,1921)-.5;
    const fine=random(px,py,4217)-.5;
    let shade=broad*17+medium*14+fine*14;
    if(water){
      const ripple=Math.sin((px+py)*.42+noise(px,py,res*2,324)*5);
      shade=broad*12+medium*8+fine*10+ripple*2.7;
      // A restrained shoreline highlight on the water side only.
      const lx=cx-c,ly=cy-r;
      const edge=Math.min(wet(get(c-1,r).terrain)?1:lx,wet(get(c+1,r).terrain)?1:1-lx,
        wet(get(c,r-1).terrain)?1:ly,wet(get(c,r+1).terrain)?1:1-ly);
      shade+=Math.max(0,.18-edge)*33;
    }else{
      // Sparse, muted grains, like tiny gravel or grass flecks.
      if(fine>.46)shade+=(fine-.46)*220;
      shade+=Math.min(7,Math.max(0,tile.elevation))*.6;
    }
    const i=(y*w+x)*4;
    pixels[i]=clamp(red+shade);pixels[i+1]=clamp(green+shade);pixels[i+2]=clamp(blue+shade*.85);pixels[i+3]=255;
  }
  return pixels;
}
