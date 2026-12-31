// The maker (maker/, docs/maker.md): what runs in a writer's browser, checked here without one.
//
// Covers the committed engine snapshot being current, the service worker parsing, bin/maker-sources.mjs on a
// throwaway site with one journal of its own and one mounted from its own repository, the clone made from its
// pack, a commit on top and the bundle that carries it (checked by real git), and the in-browser build of a
// piece with this engine's real layouts.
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

console.log("maker-sources, the clone and the bundle");
let layerSeen = {};
const tmp = mkdtempSync(join(tmpdir(), "maker-"));
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  const s = String(u);
  if (s.startsWith("file:")) return new Response(readFileSync(fileURLToPath(s)));
  return realFetch(u, init);
};
try {
  const own = join(tmp, "own");
  mkdirSync(join(own, "First-Piece"), { recursive: true });
  writeFileSync(join(own, "First-Piece/index.md"), "---\ntitle: First Piece\n---\n\nA line.\n");
  writeFileSync(join(own, "First-Piece/photo.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  git(own, "init", "-q", "-b", "main"); git(own, "add", "."); git(own, "commit", "-qm", "one");
  writeFileSync(join(own, "First-Piece/index.md"), "---\ntitle: First Piece\n---\n\nA line.\n\nA second.\n");
  git(own, "commit", "-qam", "two");
  const site = join(tmp, "site");
  mkdirSync(join(site, "journal/house/Notice"), { recursive: true });
  writeFileSync(join(site, "_config.yml"), "title: Test\nexclude:\n  - README.md\n  - bin\n");
  writeFileSync(join(site, "about.md"), "---\ntitle: About\npermalink: /about/\n---\n\nThe site's own page.\n");
  writeFileSync(join(site, "README.md"), "# repo meta\n");
  mkdirSync(join(site, "_includes/contact"), { recursive: true });
  writeFileSync(join(site, "_includes/contact/writer.md"), "Write to the writer.\n");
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
  const head = git(own, "rev-parse", "HEAD").trim();
  ok("finds both journals", src.journals.length === 2 && w && h);
  ok("a mounted journal is cloned from a pack beside sources.json", w && w.pack === "writer.pack" && w.commits === 2 && !w.files && w.repo === "example/cite-writer");
  ok("a plain journal carries its text instead", h && h.repo === "example/site" && h.prefix === "journal/house/" && "Notice/index.md" in h.files && !h.pack);
  ok("records the commit the site was built from", w && w.head === head);
  ok("carries the site's own layer, minus excludes, journals and config", src.layer && "about.md" in src.layer && "_includes/contact/writer.md" in src.layer
    && !("README.md" in src.layer) && !("_config.yml" in src.layer) && !Object.keys(src.layer).some((k) => k.startsWith("journal/")));
  layerSeen = src.layer;

  const { repo: newRepo } = await import(pathToFileURL(join(root, "maker/vendor/git-enough/repo.mjs")).href);
  const { parseCommit, walkTree } = await import(pathToFileURL(join(root, "maker/vendor/git-enough/read.mjs")).href);
  const { cloneInto, bundleSince, commitsSince } = await import(pathToFileURL(join(root, "maker/clone.mjs")).href);
  const r = newRepo();
  await cloneInto(r, pathToFileURL(join(site, "_site/maker/writer.pack")).href, head);
  const tip = parseCommit(r.objects.get(head).content);
  const entries = [...walkTree(r.objects, tip.tree)];
  const photo = entries.find((e) => e.path === "First-Piece/photo.jpg");
  ok("the clone holds the whole history", r.resolveHead() === head && r.objects.has(tip.parents[0]));
  ok("the clone leaves binaries out but keeps their entries", photo && !r.objects.has(photo.oid) && entries.find((e) => e.path === "First-Piece/index.md").size > 0);

  // a commit made on the device, the way the app makes one: the previous tree with one file laid over it
  const me = { name: "Writer", email: "", epoch: 1800000000, tz: "+0000" };
  const index = entries.map((e) => ({ path: e.path, oid: e.oid, mode: e.mode }));
  index.find((e) => e.path === "First-Piece/index.md").oid = await r.addBlob(new TextEncoder().encode("---\ntitle: First Piece\n---\n\nWritten on the device.\n"));
  const made = await r.commitTree({ tree: await r.writeTree(index), parents: [head], author: me, committer: me, message: "First Piece\n" });
  r.updateRef("refs/heads/main", made);
  ok("counts only what the device made", commitsSince(r.objects, made, head).length === 1);
  ok("no bundle when nothing was made", (await bundleSince(r, { head, base: head })) === null);
  const b = await bundleSince(r, { head: made, base: head });
  const file = join(tmp, "writer.bundle");
  writeFileSync(file, b.bytes);
  let verified = true; try { git(own, "bundle", "verify", file); } catch { verified = false; }
  ok("real git verifies the bundle against the repository", verified);
  git(own, "fetch", "-q", file, "main:refs/heads/from-device");
  ok("real git takes it: one commit on top, only the piece changed", git(own, "rev-parse", "from-device").trim() === made
    && git(own, "diff", "--name-only", head, "from-device").trim() === "First-Piece/index.md");
  ok("the binary the clone left out is still in the device's commit", git(own, "ls-tree", "-r", "--name-only", "from-device").includes("First-Piece/photo.jpg"));
} finally { rmSync(tmp, { recursive: true, force: true }); }

console.log("the in-browser build");
const { build } = await import(pathToFileURL(join(root, "maker/site.mjs")).href);
const { site } = await build(new Map([
  ["Momentary/index.md", "---\ntitle: Momentary\nauthor: Writer\n---\n\n**Big first.** Then the rest, with a [link](https://example.org).\n"],
]), { mount: "journal/writer", siteConfig: { title: "Test" } });
const html = site["_site/journal/writer/Momentary/index.html"];
const whole = (await build(new Map([["Momentary/index.md", "---\ntitle: Momentary\nauthor: Writer\n---\n\nHi.\n"]]), { mount: "journal/writer", siteConfig: { title: "Test" }, layer: layerSeen })).site;
ok("with the site's layer, the preview is the whole site", (whole["_site/about/index.html"] || "").includes("own page.")
  && (whole["_site/journal/writer/Momentary/index.html"] || "").includes("Write to the writer."));
ok("renders the piece at its own URL", !!html);
ok("year accents render from years:, as Jekyll renders them", (site["_site/css/history.css"] || "").includes("--accent-age-2026: #007d99;")
  && !(site["_site/css/history.css"] || "").includes("{%"));
const newYear = (await build(new Map([["Day/index.md", "---\ntitle: Day\nauthor: Writer\ndate: 2027-01-01\n---\n\nHi.\n"]]),
  { mount: "journal/writer", siteConfig: { title: "Test" } })).site["_site/journal/writer/Day/index.html"] || "";
ok("a date before week 1 previews as week 0", newYear.includes(">2027-W0: January 1<") && newYear.includes('<code class="date" data-year="2027">'));
ok("renders it with this engine's layout", !!html && /<html/i.test(html) && html.includes("<strong>Big first.</strong>"));


// A writer's own journal, started on the device (the maker's "your own" door): a README, the author's sitemap
// and a piece, on a bare host that has no constitution and wears no face of its own.
const own = (await build(new Map([
  ["README.md", "# a-writer\n\nA journal kept by A Writer.\n"],
  ["sitemap.xml", "---\nlayout: sitemap-author\nauthor: \"A Writer\"\n---\n"],
  ["First/index.md", "---\ntitle: First\nauthor: A Writer\npublic: true\npublished: true\n---\n\nHello.\n"],
]), { mount: "journal/a-writer", siteConfig: { title: "A Journal", constitution: false } })).site;
const ownRoot = own["_site/index.html"] || "";
ok("a journal of the writer's own previews on a bare host, root page and piece", !!own["_site/journal/a-writer/First/index.html"] && ownRoot.includes("A Writer"));
ok("the bare host's preview shows no constitution and no civic banner", !ownRoot.includes('id="readme"') && !ownRoot.includes("Civic Node"));
ok("the preview wears the neutral face, or the site's when it names one", ownRoot.includes('href="/css/face.css"')
  && ((await build(new Map(), { mount: "journal/a-writer", siteConfig: { title: "T", face: "/face/face.css" } })).site["_site/index.html"] || "").includes('href="/face/face.css"'));
ok("the engine snapshot carries the neutral face", typeof JSON.parse(readFileSync(join(root, "maker/engine.json"), "utf8")).files["css/face.css"] === "string");

globalThis.fetch = realFetch;

console.log("no accounts");
const shipped = ["app.mjs", "clone.mjs", "site.mjs", "store.mjs", "index.html"].map((f) => readFileSync(join(root, "maker", f), "utf8")).join("\n");
ok("the maker never talks to GitHub or asks for a token", !/api\.github\.com|Authorization|github_pat/i.test(shipped));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
