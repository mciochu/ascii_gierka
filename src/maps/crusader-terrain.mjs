// Adaptation rules for the 200x200 demonstration grid. Native layers remain
// available unmodified in crusader-topology.mjs.
// Flag reference: sourcehold/sourcehold-maps, sourcehold/tool/memory/map/terrain/logics.py
export const TERRAIN_CODES=Object.freeze(["sand","oasis","forest","water","hill","cliff","stone","iron","tar","rock","gravel","scrub","thick-scrub","ford","marsh","beach","moat","dunes","pebbles"]);
const PRIORITY=[0,6,9,16,7,15,12,13,18,14,1,2,3,11,10,4,17,5,8];
export function classifyNativeTerrain(flags,texture,height,sprite,directions){
  // Use native logic flags before visual texture. A rocky texture is NOT ore.
  if(flags&0x80000000)return 8;
  if(flags&0x40000000)return 16;
  if(flags&0x100000)return 3;
  if(flags&0x200000)return 13;
  if(flags&0x20000000)return 14;
  if(flags&0x80)return 9;
  if(flags&0x20000)return 6;
  if(flags&0x80000)return 7;
  if(flags&0x40000)return 18;
  if(flags&0x1000)return 2;
  if(flags&0x30)return 0;
  // This cliff-family heuristic is calibrated to the reference map; do not
  // confuse it with fully decoded per-direction movement semantics.
  if(sprite>=521&&sprite<=600&&height>8&&directions)return 5;
  if(height>9)return 4;
  if(texture&0x10)return 1;
  if(texture&0x80)return 12;
  if(texture&0x40)return 17;
  if(texture&0x20)return 15;
  if(texture&2)return 10;
  if(texture&1)return 11;
  return 0;
}

/** Preserve existing Map 01 orientation; exactly two interior source samples
 * per destination cell. Keep a higher-priority terrain feature rather than
 * erasing it by averaging. This is intentionally a lossy DEMO adapter. */
export function convertDemoTerrain(map){
  if(map.mapSize!==400)throw Error("Demo adapter expects size 400");
  const read=(id,width)=>{
    const data=map.readSection(id);
    if(data.length!==80400*width)throw Error("Invalid native layer "+id);
    return new DataView(data.buffer,data.byteOffset,data.byteLength);
  };
  const flags=read(1003,4),texture=read(1037,1),height=read(1045,1),sprite=read(1002,2),directions=read(1006,1);
  const kinds=new Uint8Array(40000),levels=new Uint8Array(40000),counts=new Uint8Array(40000);
  let i=0;
  for(let row=0;row<400;row++){
    const half=Math.min(row,399-row);
    for(let col=199-half;col<=200+half;col++,i++){
      const x=Math.floor((col-row+200)/2),y=Math.floor((row+col-199)/2);
      if(x<0||y<0||x>=200||y>=200)continue;
      const k=y*200+x,h=height.getUint8(i);
      const kind=classifyNativeTerrain(flags.getUint32(i*4,true),texture.getUint8(i),h,sprite.getUint16(i*2,true),directions.getUint8(i));
      if(PRIORITY[kind]>PRIORITY[kinds[k]])kinds[k]=kind;
      levels[k]=Math.max(levels[k],Math.min(7,Math.floor(Math.max(0,h-8)/4)));
      counts[k]++;
    }
  }
  if(i!==80400||counts.some(n=>n!==2))throw Error("Unexpected source topology");
  return kinds.map((kind,k)=>kind|(([3,13,14,16].includes(kind)?0:levels[k])<<5));
}
