import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { explodeDcl, crc32, parseCrusaderMap } from "../src/maps/crusader-map.mjs";
const plain=new TextEncoder().encode("AIAIAIAIAIAIA");
const compressed=Uint8Array.from([0,4,130,36,37,143,128,127]);
const paddedEmpty=Uint8Array.from([1,4,1,255,0]);
function fixture(side=400,slots=150){
  const previewSize=12+compressed.length,descSize=20+compressed.length;
  const header=8+previewSize+4+descSize+4*4+4;
  const size=36+20*slots,start=header+size;
  const b=new Uint8Array(start+4+12+compressed.length+3);
  const d=new DataView(b.buffer),set=(p,v)=>d.setUint32(p,v,true);
  const block=p=>{set(p,plain.length);set(p+4,compressed.length);set(p+8,crc32(plain));b.set(compressed,p+12);};
  set(0,0xffffffff);set(4,previewSize);block(8);
  const desc=8+previewSize;set(desc,descSize);set(desc+4,1);set(desc+8,42);block(desc+12);
  set(header,size);set(header+4,b.length-start);set(header+8,3);set(header+12,slots===150?172:160);
  const values=[[4,plain.length,3],[4,12+compressed.length,3],[1050,1005,1999],[0,1,0],[0,4,16+compressed.length]];
  for(let c=0;c<5;c++)for(let i=0;i<3;i++)set(header+32+4*(c*slots+i),values[c][i]);
  set(start,side);block(start+4);b.set([1,2,3],start+16+compressed.length);
  return {b,header,desc,start};
}
test("DCL known vector, CRC32 and output limits",()=>{
  assert.deepEqual(explodeDcl(compressed,plain.length),plain);
  assert.equal(crc32(new TextEncoder().encode("123456789")),0xcbf43926);
  assert.throws(()=>explodeDcl(compressed,2));
  assert.throws(()=>explodeDcl(compressed.slice(0,-1),plain.length));
});
test("DCL accepts exact byte-boundary zero flush, rejects arbitrary trailing bytes",()=>{
  assert.deepEqual(explodeDcl(paddedEmpty,0),new Uint8Array());
  assert.deepEqual(explodeDcl(paddedEmpty.slice(0,-1),0),new Uint8Array());
  assert.throws(()=>explodeDcl(Uint8Array.from([1,4,1,255,1]),0));
  assert.throws(()=>explodeDcl(Uint8Array.from([...paddedEmpty,0]),0));
});
test("classic directory layouts and declared map sizes, preserve header and unknown data",()=>{
  for(const slots of [100,150])for(const side of [160,200,300,400]){
    const {b,header}=fixture(side,slots),map=parseCrusaderMap(b);
    assert.equal(map.mapSize,side);
    assert.equal(map.validateAll(),3);
    assert.deepEqual(map.originalBytes(),b);
    assert.deepEqual(map.headerBytes(),b.slice(0,header));
    assert.deepEqual(map.readPreview(),plain);
    assert.deepEqual(map.readDescription(),plain);
    assert.equal(map.useStringTable,1);assert.equal(map.stringTableIndex,42);
    assert.deepEqual(map.readHeaderPart(1),new Uint8Array());
    assert.deepEqual(map.readHeaderUD(),new Uint8Array(4));
    assert.deepEqual(map.readSection(1005),plain);
    assert.deepEqual(map.readSection(1999),Uint8Array.from([1,2,3]));
    assert.throws(()=>map.readSection(9999));
  }
});
test("reject truncated, wrong magic, unsupported map size, duplicate sections and CRC corruption",()=>{
  const {b}=fixture();assert.throws(()=>parseCrusaderMap(b.slice(0,-1)));
  const bad=fixture().b;bad[0]=0;assert.throws(()=>parseCrusaderMap(bad));
  assert.throws(()=>parseCrusaderMap(fixture(800).b));
  const duplicate=fixture();new DataView(duplicate.b.buffer).setUint32(duplicate.header+32+4*(2*150+2),1050,true);
  assert.throws(()=>parseCrusaderMap(duplicate.b));
  const corrupted=fixture();corrupted.b[corrupted.start+12]^=1;
  assert.throws(()=>parseCrusaderMap(corrupted.b).validateAll(),/CRC/);
});
test("header CRC, size and directory version are validated, rather than blindly scanning",()=>{
  const a=fixture();a.b[16]^=1;assert.throws(()=>parseCrusaderMap(a.b),/CRC mismatch in preview/);
  const b=fixture();b.b[b.desc+20]^=1;assert.throws(()=>parseCrusaderMap(b.b),/CRC mismatch in description/);
  const c=fixture();new DataView(c.b.buffer).setUint32(4,0xffffffff,true);assert.throws(()=>parseCrusaderMap(c.b));
  const d=fixture();new DataView(d.b.buffer).setUint32(d.header+12,160,true);assert.throws(()=>parseCrusaderMap(d.b),/version/);
  const e=fixture();new DataView(e.b.buffer).setUint32(e.header-20,0xffffffff,true);assert.throws(()=>parseCrusaderMap(e.b));
});
test("input memory and returned data are isolated from the validated map",()=>{
  const {b}=fixture(),map=parseCrusaderMap(b.buffer),original=b.slice();
  b.fill(0);map.readPreview().fill(0);map.readDescription().fill(0);map.originalBytes().fill(0);
  assert.deepEqual(map.originalBytes(),original);assert.equal(map.validateAll(),3);
  assert.throws(()=>{map.sections[0].offset=0;});
  const embedded=new Uint8Array(original.length+14);embedded.set(original,7);
  assert.equal(parseCrusaderMap(new DataView(embedded.buffer,7,original.length)).mapSize,400);
});
test("optional real map validates every stored section",{skip:!process.env.DOMINIUM_MAP_FIXTURE},()=>{
  const b=readFileSync(process.env.DOMINIUM_MAP_FIXTURE),map=parseCrusaderMap(b);
  assert.equal(map.validateAll(),map.sections.length);
  assert.deepEqual(map.originalBytes(),new Uint8Array(b));
  assert.ok(map.readPreview().length>0);assert.ok(map.readDescription().length>0);
});
