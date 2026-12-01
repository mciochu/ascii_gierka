// Classic Stronghold source coordinates. See
// https://github.com/sourcehold/sourcehold-wiki/blob/master/Map-coordinates.md
export const SOURCE_SIDE=400;
export const SOURCE_TILE_COUNT=80400;
const rowOffsets=new Uint32Array(SOURCE_SIDE+1);
for(let row=0;row<SOURCE_SIDE;row++)rowOffsets[row+1]=rowOffsets[row]+2*(1+Math.min(row,SOURCE_SIDE-1-row));
export function sourceRow(row){
  if(!Number.isInteger(row)||row<0||row>=SOURCE_SIDE)return null;
  const count=rowOffsets[row+1]-rowOffsets[row];
  return {row,startCol:(SOURCE_SIDE-count)/2,count,offset:rowOffsets[row]};
}
export function sourceTileIndex(row,col){
  const r=sourceRow(row);
  if(!r||!Number.isInteger(col)||col<r.startCol||col>=r.startCol+r.count)return null;
  return r.offset+col-r.startCol;
}
export function sourceTileCoordinate(index){
  if(!Number.isInteger(index)||index<0||index>=SOURCE_TILE_COUNT)return null;
  let lo=0,hi=SOURCE_SIDE;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(rowOffsets[mid]<=index)lo=mid;else hi=mid;}
  const r=sourceRow(lo);
  return {row:lo,col:r.startCol+index-r.offset};
}
// Nominal centred map extent; actual movement and construction restrictions
// are retained in the source masks and must be applied by the game engine.
export function insideNominalMap(row,col,size){
  if(![160,200,300,400].includes(size))return false;
  const margin=(SOURCE_SIDE-size)/2,localRow=row-margin;
  if(!Number.isInteger(row)||!Number.isInteger(col)||localRow<0||localRow>=size)return false;
  const count=2*(1+Math.min(localRow,size-1-localRow)),startCol=(SOURCE_SIDE-count)/2;
  return col>=startCol&&col<startCol+count;
}
export const NATIVE_LAYER_SPECS=Object.freeze({
  terrainAndObjects:[1002,2],
  occupancyFlags:[1003,4],
  treeRockIds:[1004,2],
  visualHeight:[1005,1],
  movementDirections:[1006,1],
  unitIds:[1010,2],
  buildingIds:[1012,2],
  surfaceTexture:[1037,1],
  logicalHeight:[1045,1],
  buildingTypes:[1049,1]
});
// Read exactly one source value per serialized tile, with no interpolation,
// conversion to DOMINIUM terrain categories or arbitrary guessed flag values.
export function readNativeLayer(map,name){
  const spec=NATIVE_LAYER_SPECS[name];
  if(!spec)throw Error("Unknown native layer "+name);
  const [id,width]=spec,bytes=map.readSection(id);
  if(bytes.length!==SOURCE_TILE_COUNT*width)throw Error("Unexpected native layer length: "+id);
  const values=width===1?bytes:new (width===2?Uint16Array:Uint32Array)(SOURCE_TILE_COUNT);
  if(width!==1){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let i=0;i<values.length;i++)values[i]=width===2?view.getUint16(i*width,true):view.getUint32(i*width,true);
  }
  return {id,width,values,get(row,col){const index=sourceTileIndex(row,col);return index===null?undefined:values[index];}};
}
