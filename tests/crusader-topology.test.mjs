import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCrusaderMap } from "../src/maps/crusader-map.mjs";
import {SOURCE_TILE_COUNT,sourceRow,sourceTileIndex,sourceTileCoordinate,insideNominalMap,readNativeLayer,NATIVE_LAYER_SPECS} from "../src/maps/crusader-topology.mjs";
test("all 80400 source tiles round-trip with zero collisions and no invented tiles",()=>{
  assert.equal(SOURCE_TILE_COUNT,80400);
  assert.deepEqual(sourceRow(0),{row:0,startCol:199,count:2,offset:0});
  assert.equal(sourceRow(199).count,400);
  assert.equal(sourceRow(200).count,400);
  assert.equal(sourceRow(399).count,2);
  assert.equal(sourceTileIndex(0,198),null);
  for(let i=0;i<SOURCE_TILE_COUNT;i++){const p=sourceTileCoordinate(i);assert.equal(sourceTileIndex(p.row,p.col),i);}
});
test("classic size declarations retain centred diamond in the original coordinate space",()=>{
  for(const size of [160,200,300,400]){
    let count=0;
    for(let i=0;i<SOURCE_TILE_COUNT;i++){
      const p=sourceTileCoordinate(i);
      if(insideNominalMap(p.row,p.col,size))count++;
    }
    assert.equal(count,size*(size+2)/2);
  }
});
test("native layers retain exact values and reject truncated data",()=>{
  const bytes=new Uint8Array(SOURCE_TILE_COUNT*2);
  new DataView(bytes.buffer).setUint16(2*402,65535,true);
  const layer=readNativeLayer({readSection:id=>{assert.equal(id,1002);return bytes;}},"terrainAndObjects");
  const p=sourceTileCoordinate(402);
  assert.equal(layer.get(p.row,p.col),65535);
  assert.equal(layer.get(0,0),undefined);
  assert.throws(()=>readNativeLayer({readSection:()=>bytes.slice(1)},"terrainAndObjects"));
});
test("optional real-map layers preserve every source value",{skip:!process.env.DOMINIUM_MAP_FIXTURE},()=>{
  const map=parseCrusaderMap(readFileSync(process.env.DOMINIUM_MAP_FIXTURE));
  for(const [name,[id,width]] of Object.entries(NATIVE_LAYER_SPECS)){
    if(!map.sections.some(s=>s.id===id))continue;
    const raw=map.readSection(id),layer=readNativeLayer(map,name),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    assert.equal(layer.values.length,SOURCE_TILE_COUNT);
    for(let i=0;i<SOURCE_TILE_COUNT;i++)assert.equal(layer.values[i],width===1?raw[i]:width===2?view.getUint16(i*width,true):view.getUint32(i*width,true));
  }
});
