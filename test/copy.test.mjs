// A public copy (maker/copy.mjs): a piece rendered with this engine's includes into inert HTML, and read back.
// Run: node test/copy.test.mjs
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (n, c) => c ? pass++ : (fail++, console.log("  FAIL: " + n));
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => String(u).startsWith("file:") ? new Response(readFileSync(fileURLToPath(String(u)))) : realFetch(u, init);

const { makeCopy, readCopy } = await import(pathToFileURL(join(root, "maker/copy.mjs")).href);
const piece = [
  "---",
  "title: A Letter",
  "author: Writer",
  "date: 2026-12-01",
  "tags: [water, process]",
  "layout: journal",
  "permalink: /somewhere/else/",
  "redirect_from:",
  "  - /old/",
  "---",
  "",
  "Dear council, *please* read [the other](/journal/writer/Other/).",
  "",
  '{% include cite.html credit="A Paper" headline="It said so" url="https://example.org/x" %}',
  "",
].join("\n");
const files = new Map([["A-Letter/index.md", piece], ["Other/index.md", "---\ntitle: Other\n---\nNot in this copy.\n"]]);
const { text } = await makeCopy(files, "A-Letter", { journal: "writer", source: "a".repeat(40), siteConfig: { title: "T" }, made: "2026-12-15T00:00:00.000Z" });
const { data, html } = readCopy(text);

ok("describes the piece", data.title === "A Letter" && data.author === "Writer" && data.date === "2026-12-01" && data.tags.join() === "water,process");
ok("says where it came from", data.journal === "writer" && data.piece === "A-Letter" && data.source === "a".repeat(40) && data.made === "2026-12-15T00:00:00.000Z");
ok("drops claims on a url space", !("permalink" in data) && !("redirect_from" in data) && !("layout" in data));
ok("is the body alone, without the engine's chrome", html.includes("<em>please</em>") && !/<html|<head>|title-stack/.test(html));
ok("renders the engine's includes", html.includes("It said so") && html.includes("A Paper") && !html.includes("{%"));
ok("holds no template syntax", !/\{\{|\{%/.test(text));
ok("links to its journal relatively", html.includes('href="../Other/"'));
ok("carries only its own piece", !html.includes("Not in this copy"));
let refused = false; try { readCopy("---\ntitle: x\n---\nno provenance\n"); } catch { refused = true; }
ok("a copy without provenance is not a copy", refused);

globalThis.fetch = realFetch;
console.log(`copy: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
