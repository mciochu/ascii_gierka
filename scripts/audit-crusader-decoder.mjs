// Optional independent compatibility audit; no runtime dependency.
// Pass the absolute path to node-pkware/dist/simple/index.js and real map paths.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { explodeDcl, crc32, parseCrusaderMap } from "../src/maps/crusader-map.mjs";
import { sourceTileIndex, sourceTileCoordinate, SOURCE_TILE_COUNT, NATIVE_LAYER_SPECS, readNativeLayer } from "../src/maps/crusader-topology.mjs";
const [reference,...paths]=process.argv.slice(2);
if(!reference)throw Error("Usage: node scripts/audit-crusader-decoder.mjs /path/to/node-pkware/dist/simple/index.js file.map ...");
const {implode,explode}=await import(pathToFileURL(resolve(reference)).href);
const same=(a,b)=>assert.ok(Buffer.from(a).equals(Buffer.from(b)),"byte mismatch");
let combinations=0;
let seed=123456;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;};
for(const type of ["ascii","binary"])for(const dict of ["small","medium","large"])
 for(const length of [0,1,2,3,7,32,257,519,1024,4096,8193,20000])for(const pattern of ["zeros","periodic","random"]){
  const data=Uint8Array.from({length},(_,i)=>pattern==="zeros"?0:pattern==="periodic"?i%53:random());
  const enc=new Uint8Array(implode(data.buffer,type,dict));
  same(explodeDcl(enc,data.length),data);same(explode(enc),data);combinations++;
 }
let coordinates=0;
for(let row=0;row<400;row++){
 const first=row<200?row*(row+1):80400-(400-row)*(401-row);
 const width=row<200?2*(row+1):2*(400-row);
 const left=row<200?199-row:row-200;
 for(let j=0;j<width;j++){
  const i=first+j,col=left+j;
  assert.deepEqual(sourceTileCoordinate(i),{row,col});
  assert.equal(sourceTileIndex(row,col),i);coordinates++;
 }
}
assert.equal(coordinates,SOURCE_TILE_COUNT);
let sections=0,expandedBytes=0,compressedSections=0,layerValues=0,headers=0;
for(const path of paths){
 const b=readFileSync(path),t=performance.now(),m=parseCrusaderMap(b);
 const u=p=>b.readUInt32LE(p);
 const previewSize=u(4);same(m.readPreview(),explode(b.subarray(20,8+previewSize)));
 const desc=8+previewSize;let p=desc+4+u(desc);
 same(m.readDescription(),explode(b.subarray(desc+24,p)));
 headers+=2;
 for(let i=1;i<=4;i++){const n=u(p);same(m.readHeaderPart(i),b.subarray(p+4,p+4+n));p+=4+n;}
 same(m.readHeaderUD(),b.subarray(p,p+4));p+=4;
 assert.equal(m.directoryOffset,p);
 const size=u(p),slots=(size-36)/20,count=u(p+8),at=(c,i)=>u(p+32+4*(c*slots+i));
 assert.equal(m.sections.length,count);
 let per=0;
 for(let i=0;i<count;i++){
  const id=at(2,i),length=at(1,i),start=p+size+at(4,i),raw=b.subarray(start,start+length);
  const expected=at(3,i)?Buffer.from(explode(raw.subarray(12))):raw;
  const actual=m.readSection(id);same(expected,actual);
  if(at(3,i)){assert.equal(crc32(actual),raw.readUInt32LE(8));compressedSections++;}
  sections++;expandedBytes+=expected.length;per+=expected.length;
 }
 for(const [name,[id,width]] of Object.entries(NATIVE_LAYER_SPECS)){
  if(!m.sections.some(s=>s.id===id))continue;
  const raw=m.readSection(id),v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),layer=readNativeLayer(m,name);
  for(let i=0;i<SOURCE_TILE_COUNT;i++)assert.equal(layer.values[i],width===1?raw[i]:width===2?v.getUint16(i*width,true):v.getUint32(i*width,true));
  layerValues+=SOURCE_TILE_COUNT;
 }
 same(m.originalBytes(),b);
 console.log(JSON.stringify({path,mapSize:m.mapSize,version:m.directoryVersion,sections:count,expandedBytes:per,ms:Math.round(performance.now()-t)}));
}
console.log(JSON.stringify({combinations,coordinates,files:paths.length,sections,expandedBytes,compressedSections,headers,layerValues}));
