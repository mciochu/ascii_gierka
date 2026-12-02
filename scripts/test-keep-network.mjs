import assert from "node:assert/strict";
import {once} from "node:events";
import WebSocket from "ws";
import {applySnapshotDelta} from "../src/networking/snapshot-delta.ts";
const base=process.env.DOMINIUM_URL??"http://127.0.0.1:4189/dominium/",url=new URL(base);
const log=[];
async function post(action,body){const r=await fetch(new URL("api/lobby/"+action,base),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const result=await r.json();assert.ok(r.ok,JSON.stringify(result));return result;}
async function until(fn,label,timeout=35000){const end=Date.now()+timeout;while(Date.now()<end){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,100));}throw Error("Timeout: "+label);}
const a=await post("create",{name:"Keep validation",nick:"KeepHost",visibility:"private",aiCount:0,scenario:{id:"frontier-balanced",size:200}});
const b=await post("join",{code:a.room.code,nick:"KeepGuest"});
const auth=p=>({code:a.room.code,token:p.token});
const clients=[];
async function connect(p){
 const ws=new WebSocket("ws://"+url.host+url.pathname+"api/game",{origin:url.origin});
 const c={ws,match:null,seq:0,acks:new Map(),delta:0,errors:[],heights:[]};clients.push(c);
 ws.on("message",raw=>{const m=JSON.parse(raw.toString());if(m.kind==="welcome"){c.match=m.match;c.seq=m.lastSequence;}else if(m.kind==="snapshot"){c.match=m.match;}else if(m.kind==="delta"){c.match=applySnapshotDelta(c.match,m.delta);c.delta++;}else if(m.kind==="ack")c.acks.set(m.sequence,m);else if(m.kind==="error")c.errors.push(m);if(c.match)c.heights.push(...c.match.entities.filter(e=>e.kind==="unit"&&e.platformId).map(e=>e.heightZ));});
 await once(ws,"open");ws.send(JSON.stringify({kind:"auth",...auth(p)}));await until(()=>c.match,"welcome");return c;
}
async function cmd(c,command,ok=true){const sequence=++c.seq;c.ws.send(JSON.stringify({kind:"command",sequence,command}));const ack=await until(()=>c.acks.get(sequence),"ack");assert.equal(ack.ok,ok,JSON.stringify(ack));}
const own=(c,type)=>c.match.entities.find(e=>e.side===c.match.self&&e.type===type);
const entity=(c,id)=>c.match.entities.find(e=>e.id===id);
try{
 for(const p of [a,b])await post("ready",{...auth(p),ready:true});
 await post("start",auth(a));
 let h=await connect(a),g=await connect(b);
 const k=own(h,"keep"),lord=own(h,"lord"),glord=own(g,"lord"),gkeep=own(g,"keep"),archer=own(h,"archers");
 assert.equal(k.width,8);assert.equal(gkeep.width,8);assert.equal(lord.platformId,k.id+":roof");assert.equal(glord.platformId,gkeep.id+":roof");assert.equal(lord.heightZ,75);assert.equal(glord.heightZ,75);
 log.push("two real clients, own lord starts on roof");
 await cmd(g,{type:"move",ids:[lord.id],x:k.x,y:k.y+200},false);
 await cmd(h,{type:"garrison",ids:[archer.id],building:k.id});
 assert.equal(entity(h,archer.id).heightZ,undefined);
 log.push("door entry order accepted while archer remains on ground");
 h.ws.close();await once(h.ws,"close");h=await connect(a);assert.equal(h.seq,1);
 await until(()=>entity(h,archer.id)?.heightZ===75,"roof after reconnect");
 assert.equal(entity(h,archer.id).platformId,k.id+":roof");
 log.push("reconnect retains order and atomic door-to-roof transfer");
 await cmd(h,{type:"garrison",ids:[lord.id],building:k.id,point:{x:k.x+37.5,y:k.y+12.5}});
 await until(()=>Math.hypot(entity(h,lord.id).x-lord.x,entity(h,lord.id).y-lord.y)>40,"roof movement");
 await until(()=>Math.hypot(entity(h,lord.id).x-k.x-37.5,entity(h,lord.id).y-k.y-12.5)<1,"roof target");
 await cmd(h,{type:"move",ids:[lord.id],x:k.x+12.5,y:k.y+212.5});
 await until(()=>entity(h,lord.id)?.platformId===undefined,"descent");
 await until(()=>Math.hypot(entity(h,lord.id).x-k.x-12.5,entity(h,lord.id).y-k.y-212.5)<25,"ground target");
 assert.ok(h.delta>0&&g.delta>0);assert.ok(clients.every(c=>c.heights.every(z=>z===75)));assert.deepEqual(h.errors,[]);assert.deepEqual(g.errors,[]);
 log.push("roof movement and descent via real transport; both clients receive deltas");
 console.log(JSON.stringify({ok:true,checks:log,hostDeltas:h.delta,guestDeltas:g.delta}));
}catch(e){console.error(JSON.stringify({ok:false,checks:log,error:String(e)}));process.exitCode=1;}
finally{for(const c of clients)c.ws.terminate();await post("leave",auth(a)).catch(()=>{});await post("leave",auth(b)).catch(()=>{});}
