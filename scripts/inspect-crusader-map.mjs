import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseCrusaderMap } from "../src/maps/crusader-map.mjs";
const file=process.argv[2];
if(!file){console.error("Usage: node scripts/inspect-crusader-map.mjs <file.map>");process.exit(2);}
try{
  const bytes=readFileSync(file),map=parseCrusaderMap(bytes);
  const validated=map.validateAll();
  console.log(JSON.stringify({file,sha256:createHash("sha256").update(bytes).digest("hex"),
    sourceBytes:bytes.length,mapSize:map.mapSize,expandedBytes:map.expandedBytes,validated,
    sections:map.sections},null,2));
}catch(error){console.error("Invalid or unsupported map:",error.message);process.exitCode=1;}
