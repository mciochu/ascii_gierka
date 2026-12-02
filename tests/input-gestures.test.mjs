import test from "node:test";
import assert from "node:assert/strict";
import {classifyTouch,TouchPair,normalizeInput,edgeStrength,isDoubleTap,DEFAULT_INPUT} from "../src/input/gestures.ts";
test("touch gesture has a threshold and locks intent",()=>{
 assert.equal(classifyTouch("pending",9,100,false,false),"pending");
 assert.equal(classifyTouch("pending",10,50,false,false),"pan");
 assert.equal(classifyTouch("pending",10,350,false,false),"select");
 assert.equal(classifyTouch("pending",10,50,false,true),"select");
 assert.equal(classifyTouch("pending",10,350,true,true),"build");
 assert.equal(classifyTouch("pan",100,500,false,true),"pan");
});
test("second pointer cancels tap even after first finger leaves; pinch moves around centroid",()=>{
 const g=new TouchPair();g.down(1,{x:0,y:0});g.down(2,{x:100,y:0});
 assert.equal(g.suppressTap,true);
 assert.deepEqual(g.move(2,{x:200,y:0}),{from:{x:50,y:0},to:{x:100,y:0},scale:2});
 g.up(2);assert.equal(g.suppressTap,true);g.up(1);g.down(3,{x:1,y:1});assert.equal(g.suppressTap,false);
 g.clear();assert.equal(g.count,0);
});
test("double tap requires same target, close position and time",()=>{
 const a={id:"a",x:2,y:2,at:0};
 assert.ok(isDoubleTap(a,{...a,at:300,x:26}));assert.ok(!isDoubleTap(a,{...a,at:301}));
 assert.ok(!isDoubleTap(a,{...a,x:27}));assert.ok(!isDoubleTap(a,{...a,id:"b"}));
});
test("settings validation and proportional edge scroll",()=>{
 assert.deepEqual(normalizeInput(null),DEFAULT_INPUT);
 assert.equal(normalizeInput({profile:"modern",cameraSpeed:99}).cameraSpeed,3);
 assert.equal(normalizeInput({profile:"modern",cameraSpeed:-1}).profile,"modern");
 assert.equal(edgeStrength(12,0,100),.5);assert.equal(edgeStrength(88,0,100),-.5);assert.equal(edgeStrength(50,0,100),0);
});
