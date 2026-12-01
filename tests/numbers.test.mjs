import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {wholeStock,wholeNumber,signedWhole,healthPercent,wholeProgress,displaySaveDate} from "../src/ui/numbers.ts";
test("whole stock never advertises more available resources than the player can spend",()=>{
 for(const amount of [0,.001,.99,1,1.9,12.25,1240.99,1234567.89]){
  const displayed=Number(wholeStock(amount).replace(/\s/g,""));
  assert.equal(displayed,Math.floor(amount));
 }
 assert.equal(wholeStock(-.1),"0");
 assert.equal(wholeStock(NaN),"—");
});
test("whole statistics and signed balances round symmetrically and never display negative zero",()=>{
 for(const [input,expected] of [[12.4,"12"],[12.5,"13"],[-12.5,"-13"],[-.3,"0"],[0,"0"]])assert.equal(wholeNumber(input),expected);
 assert.equal(signedWhole(4.5),"+5");assert.equal(signedWhole(-4.5),"-5");assert.equal(signedWhole(-.1),"0");assert.equal(signedWhole(.1),"0");
});
test("health and progress preserve meaningful thresholds",()=>{
 assert.equal(healthPercent(0),"0");assert.equal(healthPercent(.01),"1");
 assert.equal(healthPercent(99.99),"99");assert.equal(healthPercent(100),"100");
 assert.equal(wholeProgress(99.99),"99");assert.equal(wholeProgress(100),"100");
 assert.equal(wholeProgress(-2),"0");
});
test("save date has no fractional seconds",()=>{
 assert.doesNotMatch(displaySaveDate("2026-12-01T14:00:00.987Z"),/987/);
 assert.equal(displaySaveDate("invalid"),"nieznanej daty");
});
test("all fractional resource display paths use the shared integer formatter without changing save precision", () => {
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const main=read("src/main.ts"),reports=read("src/ui/session-reports.ts"),inspector=read("src/ui/session-inspector.ts"),runtime=read("src/runtime/local-runtime.ts");
 assert.doesNotMatch(main,/\.toFixed\(|maximumFractionDigits:\s*[1-9]/);
 for(const value of ["gold","food","wood","stone"])assert.ok(main.includes("wholeStock("+value+")"),value);
 assert.match(reports,/wholeStock\(m.foodConsumed\)/);assert.match(reports,/signedWhole\(m.taxes\)/);
 assert.match(reports,/wholeStock\(n\)/);assert.match(inspector,/100\*e.health\/Math.max\(1,e.maxHealth\)/);
 assert.match(runtime,/JSON.stringify\(session.checkpoint\(\)\)/);
 });
