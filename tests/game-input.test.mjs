import test from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_INPUT_SETTINGS,TouchGesture,normalizeInputSettings,isDoubleTap,remapKey} from "../src/ui/game-input.ts";
import {viewportToWorld,worldToViewport} from "../src/engine/grid.ts";
import {projectSpatialPoint,spatialPointOnCameraPlane} from "../src/engine/building-geometry.ts";
import {createGameSession,restoreGameSession} from "../src/engine/game-session.mjs";
import {createScenarioGrid} from "../src/maps/session-scenarios.ts";
import {wallLine} from "../src/engine/construction.ts";

const p=(x,y)=>({x,y});
const settings=DEFAULT_INPUT_SETTINGS;

test("tap, drag, long press and explicit box have mutually exclusive outcomes",()=>{
  const g=new TouchGesture();
  g.start(1,p(20,20),0,"map");
  assert.deepEqual(g.end(1,p(21,19),settings),{kind:"tap",start:p(20,20),point:p(21,19)});
  g.start(1,p(20,20),0,"map");
  assert.deepEqual(g.move(1,p(31,20),90,settings),{kind:"pan",delta:p(11,0)});
  assert.equal(g.end(1,p(35,25),settings),undefined);
  g.start(1,p(20,20),0,"map");
  assert.deepEqual(g.hold(1),p(20,20));
  assert.equal(g.move(1,p(35,25),400,settings)?.kind,"box");
  assert.equal(g.end(1,p(40,25),settings)?.kind,"box");
  g.start(1,p(20,20),0,"box");
  assert.equal(g.move(1,p(35,25),50,settings)?.kind,"box");
  assert.equal(g.end(1,p(40,25),settings)?.kind,"box");
});

test("a second finger cancels selection and construction and cannot leak a tap on release",()=>{
  for(const intent of ["map","box","build","line"]){
    const g=new TouchGesture();
    g.start(1,p(20,20),0,intent);
    g.start(2,p(70,20),20,intent);
    assert.deepEqual(g.move(2,p(90,20),40,settings),{kind:"pinch",from:p(45,20),to:p(55,20),scale:1.4});
    assert.equal(g.end(2,p(90,20),settings),undefined);
    assert.equal(g.move(1,p(20,55),300,settings),undefined);
    assert.equal(g.end(1,p(20,55),settings),undefined);
    g.start(3,p(40,30),500,intent);g.cancel();
    assert.equal(g.end(3,p(40,30),settings),undefined);
  }
});

test("twist quantizes to a quarter turn and honors the rotation preference",()=>{
  for(const touchRotate of [true,false]){
    const gesture=new TouchGesture();
    gesture.start(1,p(40,40),0,"map");
    gesture.start(2,p(80,40),10,"map");
    gesture.move(2,p(40,80),40,settings);
    const result=gesture.end(2,p(40,80),{...settings,touchRotate});
    assert.equal(result?.kind,touchRotate?"rotate":undefined);
    assert.equal(result?.quarters,touchRotate?1:undefined);
    assert.equal(gesture.end(1,p(40,40),settings),undefined);
  }
});

test("double tap bounds and persistent keyboard settings reject collisions",()=>{
  const first={at:100,point:p(15,30)};
  assert.equal(isDoubleTap(first,{at:300,point:p(25,32)}),true);
  assert.equal(isDoubleTap(first,{at:401,point:p(25,32)}),false);
  assert.equal(isDoubleTap(first,{at:300,point:p(70,32)}),false);
  const modern=normalizeInputSettings({profile:"modern",keys:{q:"a",e:"f2",g:"f2"},touchSlop:2});
  assert.deepEqual(modern.keys,{e:"f2"});
  assert.equal(modern.touchSlop,8);
  assert.equal(remapKey(modern,"f2"),"e");
  assert.equal(remapKey(modern,"e"),"");
});

test("rotated geometry, camera inverse and unit elevation agree in all eight views",()=>{
  const point={x:1235,y:1520,z:75};
  for(const flat of [true,false])for(const quarter of [0,1,2,3]){
    const camera={position:p(400,200),pivot:p(1000,1000),zoom:.69,flat,quarter};
    const screen=worldToViewport(point,camera),back=viewportToWorld(screen,camera);
    assert.ok(Math.hypot(back.x-point.x,back.y-point.y)<1e-8);
    const graphics=worldToViewport(spatialPointOnCameraPlane(point,flat?"top-down":"dimetric",quarter),camera);
    const selection=projectSpatialPoint(point,camera);
    assert.ok(Math.hypot(graphics.x-selection.x,graphics.y-selection.y)<1e-8);
  }
});

const scenario={id:"frontier-balanced",size:200,participants:2};
const make=()=>createGameSession([{id:"a",nick:"A"},{id:"b",nick:"B"}],0,{scenario});

test("an invalid middle segment rejects the entire atomic wall order and preserves stock",()=>{
  const session=make(),before=session.snapshot(0),grid=createScenarioGrid(scenario);
  const keep=before.entities.find(e=>e.side===0&&e.type==="keep"), tileSize=grid.tileWidth;
  const start=p(keep.x-10*tileSize,keep.y),end=p(keep.x+10*tileSize,keep.y);
  assert.ok(wallLine(grid,start,end).length>3);
  assert.throws(()=>session.command(0,{type:"build-line",building:"wall-low",start,end,atomic:true}));
  const after=session.snapshot(0);
  assert.deepEqual(after.players[0].stock,before.players[0].stock);
  assert.deepEqual(after.entities,before.entities);
});

test("patrol ownership, checkpoints and stop use the shared command path",()=>{
  const session=make(),view=session.snapshot(0);
  const unit=view.entities.find(e=>e.side===0&&e.type==="spearmen");
  const cmd={type:"patrol",ids:[unit.id],x:unit.x+125,y:unit.y};
  assert.throws(()=>session.command(1,cmd),{status:403});
  session.command(0,cmd);
  const patrol=session.checkpoint().entities.find(e=>e.id===unit.id);
  assert.equal(patrol.patrol,true);
  assert.equal(patrol.movementOrders.length,2);
  const restored=restoreGameSession(session.checkpoint(),0);
  assert.deepEqual(restored.snapshot(0),session.snapshot(0));
  restored.command(0,{type:"stop",ids:[unit.id]});
  assert.equal(restored.checkpoint().entities.find(e=>e.id===unit.id).patrol,undefined);
});
