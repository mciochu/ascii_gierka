import test from "node:test";
import assert from "node:assert/strict";
import {generateNickname,loadNickname,saveNickname,validNickname,NICK_KEY} from "../src/multiplayer/profile.ts";
test("generated nick is valid and saved across reloads; custom nick persists",()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const first=loadNickname(storage);assert.ok(validNickname(first));assert.equal(values.get(NICK_KEY),first);
 assert.equal(loadNickname(storage),first);assert.ok(saveNickname(storage,"  Mój   rycerz  "));
 assert.equal(loadNickname(storage),"Mój rycerz");assert.equal(saveNickname(storage,"x"),false);
 assert.equal(loadNickname(storage),"Mój rycerz");
 assert.equal(generateNickname(()=>0),"Srebrny Rycerz100");
 assert.ok(validNickname(generateNickname(()=>0.99999)));
});
test("storage failure or invalid previous value never blocks multiplayer",()=>{
 const blocked={getItem(){throw Error()},setItem(){throw Error()}};
 assert.ok(validNickname(loadNickname(blocked)));assert.ok(saveNickname(blocked,"Rycerz"));
 assert.ok(validNickname(loadNickname({getItem:()=>"",setItem(){}})));
 assert.equal(validNickname("a\u0000b"),false);
});
