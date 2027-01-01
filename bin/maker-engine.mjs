#!/usr/bin/env node
// Write maker/engine.json: this engine's templates and assets as text, laid out the way bin/sync.sh lays them…
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const eng = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEXT = /\.(md|markdown|html|yml|yaml|json|css|js|xml|xsl|txt|svg)$/i;
function walk(root, prefix, into) {
  for (const name of readdirSync(root).sort()) {
    const abs = join(root, name), rel = prefix + name;
    if (statSync(abs).isDirectory()) walk(abs, rel + "/", into);
    else if (TEXT.test(name)) into[rel] = readFileSync(abs, "utf8");
  }
  return into;
}
export function engineSnapshot() {
  const files = {};
  for (const d of ["_includes", "_layouts", "css", "js"]) walk(join(eng, d), d + "/", files);
  for (const k of Object.keys(files)) if (/^_includes\/(contact|constitution)\//.test(k)) delete files[k];
  walk(join(eng, "skel"), "", files);
  delete files["maker-sw.js"];
  return JSON.stringify({ config: readFileSync(join(eng, "_config.yml"), "utf8"), files }) + "\n";
}
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const i = process.argv.indexOf("--out");
  const out = i > 0 ? process.argv[i + 1] : join(eng, "maker/engine.json"), want = engineSnapshot();
  if (process.argv.includes("--check")) {
    const ok = existsSync(out) && readFileSync(out, "utf8") === want;
    if (!ok) { console.error("maker/engine.json is stale: run node bin/maker-engine.mjs"); process.exit(1); }
    console.log("maker/engine.json is current");
  } else { writeFileSync(out, want); console.log("wrote " + out); }
}
