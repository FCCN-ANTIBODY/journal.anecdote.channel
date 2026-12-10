// The maker (maker/, docs/maker.md): what runs in a writer's browser, checked here without one.
//
// Covers the committed engine snapshot being current, the service worker parsing, bin/maker-sources.mjs on a
// throwaway site with one journal of its own and one mounted from its own repository, the in-browser build of
// a piece with this engine's real layouts, and the send path against a stand-in for GitHub's API.
// Run: node test/maker.test.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (n, c) => c ? pass++ : (fail++, console.log("  FAIL: " + n));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const git = (cwd, ...a) => run("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "protocol.file.allow=always", ...a], cwd);

console.log("what is committed");
let fresh = true; try { run("node", [join(root, "bin/maker-engine.mjs"), "--check"]); } catch { fresh = false; }
ok("maker/engine.json matches this engine (run node bin/maker-engine.mjs)", fresh);
let parses = true; try { run("node", ["--check", join(root, "skel/maker-sw.js")]); } catch { parses = false; }
ok("skel/maker-sw.js parses", parses);
const pins = readFileSync(join(root, "maker/vendor/PINS"), "utf8");
ok("maker/vendor/PINS names a commit for each source", /^jekyll-enough [0-9a-f]{40}$/m.test(pins) && /^anecdote\.channel [0-9a-f]{40}$/m.test(pins));

console.log("maker-sources");
const tmp = mkdtempSync(join(tmpdir(), "maker-"));
try {
  const own = join(tmp, "own");
  mkdirSync(join(own, "First-Piece"), { recursive: true });
  writeFileSync(join(own, "First-Piece/index.md"), "---\ntitle: First Piece\n---\n\nA line.\n");
  writeFileSync(join(own, "First-Piece/photo.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  git(own, "init", "-q", "-b", "main"); git(own, "add", "."); git(own, "commit", "-qm", "one");
  const site = join(tmp, "site");
  mkdirSync(join(site, "journal/house/Notice"), { recursive: true });
  writeFileSync(join(site, "_config.yml"), "title: Test\n");
  writeFileSync(join(site, "journal/house/Notice/index.md"), "---\ntitle: Notice\n---\n\nPosted.\n");
  git(site, "init", "-q", "-b", "main");
  git(site, "remote", "add", "origin", "https://github.com/example/site.git");
  git(site, "submodule", "add", "-q", own, "journal/writer");
  git(site, "config", "-f", ".gitmodules", "submodule.journal/writer.url", "https://github.com/example/cite-writer.git");
  git(site, "add", "."); git(site, "commit", "-qm", "site");
  const out = join(site, "_site/maker/sources.json");
  run("node", [join(root, "bin/maker-sources.mjs"), "--site", site, "--out", out]);
  const src = JSON.parse(readFileSync(out, "utf8"));
  const w = src.journals.find((j) => j.path === "journal/writer"), h = src.journals.find((j) => j.path === "journal/house");
  ok("finds both journals", src.journals.length === 2 && w && h);
  ok("a mounted journal sends to its own repository, at its root", w && w.repo === "example/cite-writer" && w.prefix === "");
  ok("a plain journal sends to the site's repository, under its path", h && h.repo === "example/site" && h.prefix === "journal/house/");
  ok("records the commit the site was built from", w && w.head === git(own, "rev-parse", "HEAD").trim());
  ok("carries the text and leaves binaries to the live site", w && "First-Piece/index.md" in w.files && !("First-Piece/photo.jpg" in w.files));
} finally { rmSync(tmp, { recursive: true, force: true }); }

console.log("the in-browser build");
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  const s = String(u);
  if (s.startsWith("file:")) return new Response(readFileSync(fileURLToPath(s)));
  return realFetch(u, init);
};
const { build } = await import(pathToFileURL(join(root, "maker/site.mjs")).href);
const { site } = await build(new Map([
  ["Momentary/index.md", "---\ntitle: Momentary\nauthor: Writer\n---\n\n**Big first.** Then the rest, with a [link](https://example.org).\n"],
]), { mount: "journal/writer", siteConfig: { title: "Test" } });
const html = site["_site/journal/writer/Momentary/index.html"];
ok("renders the piece at its own URL", !!html);
ok("renders it with this engine's layout", !!html && /<html/i.test(html) && html.includes("<strong>Big first.</strong>"));

console.log("sending");
const { publish, Conflict } = await import(pathToFileURL(join(root, "maker/publish.mjs")).href);
function github(head, theirs = []) {
  const calls = [];
  globalThis.fetch = async (u, init = {}) => {
    const m = init.method || "GET", p = String(u).replace("https://api.github.com/repos/example/cite-writer", "");
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ m, p, body, auth: init.headers && init.headers.Authorization });
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
    if (m === "GET" && p.startsWith("/git/ref/")) return json({ object: { sha: head } });
    if (m === "GET" && p.startsWith("/compare/")) return json({ files: theirs.map((filename) => ({ filename })) });
    if (m === "GET" && p.startsWith("/git/commits/")) return json({ tree: { sha: "tree0" } });
    if (m === "POST" && p === "/git/trees") return json({ sha: "tree1" });
    if (m === "POST" && p === "/git/commits") return json({ sha: "c".repeat(40) });
    if (m === "PATCH") return json({});
    return new Response("{}", { status: 404 });
  };
  return calls;
}
let calls = github("a".repeat(40));
const res = await publish({ repo: "example/cite-writer", token: "t0k", base: "a".repeat(40), changes: new Map([["Momentary/index.md", "new text\n"], ["Old/index.md", null]]), message: "Momentary" });
ok("one commit, on top of the branch, fast-forward only", res.sha === "c".repeat(40) && calls.at(-1).m === "PATCH" && calls.at(-1).body.force === false
  && calls.find((c) => c.p === "/git/commits" && c.m === "POST").body.parents[0] === "a".repeat(40));
const tree = calls.find((c) => c.p === "/git/trees").body;
ok("only the changed files, over the current tree", tree.base_tree === "tree0" && tree.tree.length === 2 && tree.tree.find((t) => t.path === "Old/index.md").sha === null);
ok("the token goes only to api.github.com", calls.every((c) => c.auth === "Bearer t0k"));
calls = github("b".repeat(40), ["Other/index.md"]);
const moved = await publish({ repo: "example/cite-writer", token: "t", base: "a".repeat(40), changes: new Map([["Momentary/index.md", "x"]]), message: "m" });
ok("goes ahead when the branch moved elsewhere", moved.movedFrom === "b".repeat(40));
calls = github("b".repeat(40), ["Momentary/index.md"]);
let refused = null; try { await publish({ repo: "example/cite-writer", token: "t", base: "a".repeat(40), changes: new Map([["Momentary/index.md", "x"]]), message: "m" }); } catch (e) { refused = e; }
ok("refuses when the same file moved on GitHub, and writes nothing", refused instanceof Conflict && !calls.some((c) => c.m !== "GET"));
globalThis.fetch = realFetch;

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
