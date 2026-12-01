#!/usr/bin/env node
// Install the narrowly scoped public-port lobby proxy into the existing shared
// Karcianka static server. Output a candidate for syntax/smoke testing first.
import {readFileSync,writeFileSync} from "node:fs";
const [source,destination]=process.argv.slice(2);
if(!source||!destination||source===destination)throw Error("Usage: node patch-public-gateway.mjs SOURCE CANDIDATE");
let text=readFileSync(source,"utf8");
const marker="// DOMINIUM_LOBBY_PROXY_V1";
if(!text.includes(marker)){
 const anchor="const server = createServer((req, res) => {";
 if(!text.includes(anchor)||!text.includes("const dominiumPrefix = '/dominium';"))throw Error("Unsupported public gateway; inspect manually.");
 text=text.replace("import { createServer } from 'node:http';","import { createServer, request as upstreamRequest } from 'node:http';");
 text=text.replace(anchor,`
// DOMINIUM_LOBBY_PROXY_V1
function proxyDominiumLobby(req,res){
  let path;
  try { path=new URL(req.url ?? '/', 'http://localhost').pathname; } catch { return false; }
  if(!path.startsWith('/dominium/api/lobby/'))return false;
  const fail=()=>{
    if(res.destroyed||res.writableEnded)return;
    if(res.headersSent){res.destroy();return;}
    res.writeHead(502,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:'Serwer rozgrywki jest chwilowo niedostępny.'}));
  };
  const headers={};
  for(const name of ['content-type','content-length','sec-fetch-site','origin']){
    if(req.headers[name]!==undefined)headers[name]=req.headers[name];
  }
  const upstream=upstreamRequest({hostname:'127.0.0.1',port:4175,path:req.url,method:req.method,headers,timeout:12000},reply=>{
    const outgoing={'Cache-Control':'no-store','Content-Type':reply.headers['content-type']??'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};
    if(reply.headers.allow)outgoing.Allow=reply.headers.allow;
    res.writeHead(reply.statusCode??502,outgoing);
    reply.on('error',()=>res.destroy());reply.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy(new Error('Lobby timeout')));
  upstream.on('error',fail);req.on('aborted',()=>upstream.destroy());
  res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
  req.pipe(upstream);return true;
}
${anchor}
  if(proxyDominiumLobby(req,res))return;`);
}
writeFileSync(destination,text,{mode:0o700});
