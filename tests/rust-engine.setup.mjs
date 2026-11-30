import { readFile } from "node:fs/promises";
import { initRustEngine } from "../src/engine/rust-engine.ts";

const wasm = await readFile(new URL("../public/wasm/dominium_engine.wasm", import.meta.url));
await initRustEngine(wasm);