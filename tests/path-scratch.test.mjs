import test from "node:test";
import assert from "node:assert/strict";
import {createWorldGrid,findGridPath,tileAt} from "../src/engine/grid.ts";
test("reused path scratch never leaks prior visitation or stale dynamic blockers",()=>{
 const g=createWorldGrid(200),a={x:12.5*2,y:12.5*2},b={x:12.5*2+125,y:12.5*2};
 for(let row=0;row<20;row++)for(let col=0;col<20;col++){const t=tileAt(g,col,row);t.walkable=true;t.terrain="sand";t.elevation=0;}
 const route=findGridPath(g,a,b);assert.ok(route?.length);
 assert.equal(findGridPath(g,a,b,0),null);
 assert.deepEqual(findGridPath(g,a,b),route);
 for(let row=0;row<g.rows;row++)tileAt(g,3,row).walkable=false;
 assert.equal(findGridPath(g,a,b),null);
 tileAt(g,3,1).walkable=true;
 assert.deepEqual(findGridPath(g,a,b),route);
 const other=createWorldGrid(200);assert.ok(Array.isArray(findGridPath(other,a,b))||findGridPath(other,a,b)===null);
});
