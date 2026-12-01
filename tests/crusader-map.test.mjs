import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { explodeDcl, crc32, parseCrusaderMap } from "../src/maps/crusader-map.mjs";
const plain=new TextEncoder().encode("AIAIAIAIAIAIA");
const compressed=Uint8Array.from([0,4,130,36,37,143,128,127]);
function fixture(side=400,slots=150){
  const size=36+20*slots,header=20,start=header+size;
  const b=new Uint8Array(start+4+12+compressed.length+3);
  const d=new DataView(b.buffer),set=(p,v)=>d.setUint32(p,v,true);
  set(0,0xffffffff);set(header,size);set(header+4,b.length-start);set(header+8,3);
  const values=[[4,plain.length,3],[4,12+compressed.length,3],[1050,1005,1999],[0,1,0],[0,4,16+compressed.length]];
  for(let c=0;c<5;c++)for(let i=0;i<3;i++)set(header+32+4*(c*slots+i),values[c][i]);
  set(start,side);set(start+4,plain.length);set(start+8,compressed.length);set(start+12,crc32(plain));
  b.set(compressed,start+16);b.set([1,2,3],start+16+compressed.length);
  return b;
}
test("DCL known vector, CRC32 and output limits",()=>{
  assert.deepEqual(explodeDcl(compressed,plain.length),plain);
  assert.equal(crc32(new TextEncoder().encode("123456789")),0xcbf43926);
  assert.throws(()=>explodeDcl(compressed,2));
  assert.throws(()=>explodeDcl(compressed.slice(0,-1),plain.length));
});
test("classic directory layouts and declared map sizes, preserve unknown section and original bytes",()=>{
  for(const slots of [100,150])for(const side of [160,200,300,400]){
    const b=fixture(side,slots),map=parseCrusaderMap(b);
    assert.equal(map.mapSize,side);
    assert.equal(map.validateAll(),3);
    assert.deepEqual(map.originalBytes(),b);
    assert.deepEqual(map.headerBytes(),b.slice(0,20));
    assert.deepEqual(map.readSection(1005),plain);
    assert.deepEqual(map.readSection(1999),Uint8Array.from([1,2,3]));
    assert.throws(()=>map.readSection(9999));
  }
});
test("reject truncated, wrong magic, unsupported map size, duplicate sections and CRC corruption",()=>{
  const b=fixture();assert.throws(()=>parseCrusaderMap(b.slice(0,-1)));
  const bad=fixture();bad[0]=0;assert.throws(()=>parseCrusaderMap(bad));
  assert.throws(()=>parseCrusaderMap(fixture(800)));
  const duplicate=fixture();new DataView(duplicate.buffer).setUint32(20+32+4*(2*150+2),1050,true);
  assert.throws(()=>parseCrusaderMap(duplicate));
  const corrupted=fixture();corrupted[20+3036+12]^=1;
  assert.throws(()=>parseCrusaderMap(corrupted).validateAll(),/CRC/);
});
test("optional real map validates every stored section",{skip:!process.env.DOMINIUM_MAP_FIXTURE},()=>{
  const b=readFileSync(process.env.DOMINIUM_MAP_FIXTURE),map=parseCrusaderMap(b);
  assert.equal(map.validateAll(),map.sections.length);
  assert.deepEqual(map.originalBytes(),new Uint8Array(b));
});
