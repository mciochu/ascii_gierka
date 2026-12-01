import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {inflateSync} from "node:zlib";
import {parseCrusaderMap} from "../src/maps/crusader-map.mjs";
import {classifyNativeTerrain,convertDemoTerrain,TERRAIN_CODES} from "../src/maps/crusader-terrain.mjs";
import {MAP_ONE_PACKED} from "../src/maps/map-01-data.ts";
test("native flags distinguish resource deposits, rocks, gravel and water even when texture overlaps",()=>{
 const kind=(f,t=0,h=8,s=5782,d=0)=>TERRAIN_CODES[classifyNativeTerrain(f,t,h,s,d)];
 assert.equal(kind(0x8000,2),"gravel");
 assert.equal(kind(0x28000,2),"stone");
 assert.equal(kind(0x8080,2),"rock");
 assert.equal(kind(0x88000,2),"iron");
 assert.equal(kind(0x48000,2),"pebbles");
 assert.equal(kind(0x9000,16),"forest");
 assert.equal(kind(0x100000,0),"water");
 assert.equal(kind(0x200000,0),"ford");
 assert.equal(kind(0x20008000,0),"marsh");
 assert.equal(kind(0,0,14,524,1),"cliff");
 assert.equal(kind(0,0,14,524,0),"hill");
});
test("demo resampling prioritizes native ore over decorative texture and produces exactly 40000 cells",()=>{
 const layers={1003:new Uint8Array(80400*4),1037:new Uint8Array(80400).fill(2),1045:new Uint8Array(80400).fill(8),1002:new Uint8Array(80400*2),1006:new Uint8Array(80400)};
 new DataView(layers[1003].buffer).setUint32(1000*4,0x20000,true);
 const result=convertDemoTerrain({mapSize:400,readSection:id=>layers[id]});
 assert.equal(result.length,40000);
 assert.equal(result.filter(k=>(k&31)===6).length,1);
 assert.equal(result.filter(k=>(k&31)===10).length,39999);
});
test("optional original map regenerates identical terrain bytes",{skip:!process.env.DOMINIUM_MAP_FIXTURE},()=>{
 const map=parseCrusaderMap(readFileSync(process.env.DOMINIUM_MAP_FIXTURE));
 const result=convertDemoTerrain(map);
 assert.deepEqual(result,new Uint8Array(inflateSync(Buffer.from(MAP_ONE_PACKED,"base64"))));
});
