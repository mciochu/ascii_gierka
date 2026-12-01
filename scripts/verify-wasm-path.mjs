import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const assetDirectory = path.resolve("dist/assets");
// The main game is lazy-loaded from the startup menu, so the engine
// can live in a separate chunk instead of the index entry bundle.
const bundles = (await readdir(assetDirectory)).filter(file=>file.endsWith(".js"));
const candidates = [];
for(const file of bundles){
  const content=await readFile(path.join(assetDirectory,file),"utf8");
  if(content.includes("wasm/dominium_engine.wasm"))candidates.push(content);
}
if(candidates.length!==1)throw new Error("Expected exactly one Rust engine browser chunk.");
const bundle=candidates[0];
const baseMatch = /function\s+[A-Za-z_$][\w$]*\(\)\s*\{\s*return\s*["']\/dominium\/["']\s*;?\s*\}/.exec(bundle);
const wasmIndex = bundle.indexOf("wasm/dominium_engine.wasm");
if (!baseMatch || wasmIndex < 0 || wasmIndex < baseMatch.index || wasmIndex - baseMatch.index > 500) {
  throw new Error("The browser bundle does not resolve the Rust engine under /dominium/wasm/; refusing to publish a blank game.");
}

console.log("Verified Rust/WASM URL: /dominium/wasm/dominium_engine.wasm");