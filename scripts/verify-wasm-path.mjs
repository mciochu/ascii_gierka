import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const assetDirectory = path.resolve("dist/assets");
const bundles = (await readdir(assetDirectory)).filter((file) => /^index-.*\.js$/.test(file));
if (bundles.length !== 1) {
  throw new Error(`Expected exactly one application bundle, found ${bundles.length}.`);
}

const bundle = await readFile(path.join(assetDirectory, bundles[0]), "utf8");
const baseMatch = /function\s+[A-Za-z_$][\w$]*\(\)\s*\{\s*return\s*["']\/dominium\/["']\s*;?\s*\}/.exec(bundle);
const wasmIndex = bundle.indexOf("wasm/dominium_engine.wasm");
if (!baseMatch || wasmIndex < 0 || wasmIndex < baseMatch.index || wasmIndex - baseMatch.index > 500) {
  throw new Error("The browser bundle does not resolve the Rust engine under /dominium/wasm/; refusing to publish a blank game.");
}

console.log("Verified Rust/WASM URL: /dominium/wasm/dominium_engine.wasm");