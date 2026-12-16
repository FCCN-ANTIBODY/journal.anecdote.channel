// The launch ring (docs/ring.md): both halves parse, and a ring reads a declaration the way the engine writes it.
// The handshake itself runs in a browser; it was proven in Chromium (see docs/ring.md) and is re-run there by hand.
// Run: node test/ring.test.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (n, c) => c ? pass++ : (fail++, console.log("  FAIL: " + n));
const parses = (f) => { try { execFileSync("node", ["--check", join(root, f)], { stdio: "ignore" }); return true; } catch { return false; } };

ok("js/frame.js parses", parses("js/frame.js"));
ok("ring/ring.mjs parses", parses("ring/ring.mjs"));
ok("ring/declaration.mjs parses", parses("ring/declaration.mjs"));

const { readDeclaration, fetchDeclaration } = await import(pathToFileURL(join(root, "ring/declaration.mjs")).href);
// What bin/build.sh serves for a site with `posture: sheaf` and the neutral face (front matter stripped by Jekyll).
const built = `# comment\nrole: journal\nid: ""\nname: ""\ncontent: journal/\n\nposture: "sheaf"\n\nframe: "/"\n\nface:\n  # how\n  wears: "/css/face.css"\n  accepts: port\n\ncsp: "default-src 'self'; script-src 'self'"\n\n# The engine commit this build used.\nengine_commit: "${"a".repeat(40)}"\n`;
const d = readDeclaration(built);
ok("reads the role and posture", d.role === "journal" && d.posture === "sheaf");
ok("reads the frame path", d.frame === "/");
ok("reads the face section", d.face && d.face.wears === "/css/face.css" && d.face.accepts === "port");
ok("reads the policy with its single quotes intact", d.csp === "default-src 'self'; script-src 'self'");
ok("reads the engine commit", d.engine_commit === "a".repeat(40));
ok("an empty value is an empty string, not a section", d.id === "" && d.name === "");
ok("ignores what it does not understand", readDeclaration("posture: face\n  stray: 1\nlist:\n  - a\n").posture === "face");

const seen = [];
const fake = async (u) => { seen.push(new URL(u).pathname); return new URL(u).pathname === "/journal.yml" ? new Response("posture: face\n") : new Response("", { status: 404 }); };
const got = await fetchDeclaration("https://engine.example", fake);
ok("looks at /.well-known/ first, then the file itself", seen.join(",") === "/.well-known/journal.yml,/journal.yml" && got.at === "/journal.yml" && got.posture === "face");

const tpl = readFileSync(join(root, "skel/journal.yml"), "utf8");
ok("the engine's declaration carries every key a ring reads", ["posture:", "frame:", "face:", "wears:", "accepts:", "csp:"].every((k) => tpl.includes(k)));
const ring = readFileSync(join(root, "ring/index.html"), "utf8");
ok("the ring page names the engine in frame-src and connect-src", /frame-src https:\/\/journal\.anecdote\.channel/.test(ring) && /connect-src 'self' https:\/\/journal\.anecdote\.channel/.test(ring));
const frame = readFileSync(join(root, "js/frame.js"), "utf8");
ok("the engine takes a port only from the window that framed it", frame.includes("e.source !== window.parent"));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
