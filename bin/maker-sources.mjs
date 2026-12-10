#!/usr/bin/env node
// Write the site's journals as the maker's starting point: _site/maker/sources.json, plus one pack per journal.
//
//   node <engine>/bin/maker-sources.mjs [--site DIR] [--out FILE]      (bin/build.sh runs it after Jekyll)
//
// For every author mounted under the journal dir (`journal:` in _config.yml, default journal/):
//
//   { journal, site: repo, layer: { path: text }, journals: [{ name, path, repo, branch, prefix, head, pack?, files?, gitlinks }] }
//
// `layer` is the site's own pages, includes and data as committed (its root page, its journal index, its
// _includes/contact/…): what the site's Jekyll builds besides the engine and the journals, so the maker's
// preview is the whole site and not only the journal. It leaves out what `exclude:` leaves out, the journal
// dir (each journal is carried on its own), submodules, dotted paths and _config.yml (site.json carries the
// config, already rendered).
//
// A mount that is a submodule is its own repository, and the maker CLONES it: `pack` names a packfile next to
// sources.json holding the repository's whole history (every commit and tree, and every text blob), so the
// writer's device holds the journal's own lineage and becomes its origin from then on. Binary blobs (exhibits,
// audio) are left out; their tree entries stay, so a commit made on the device keeps them, and the preview
// takes them from the live site. A plain directory is part of the site's repository, which is not cloned:
// `files` carries its text instead, and the device starts it as a fresh root commit.
// Everything here is already public in those repositories; this only puts it on the site's own origin.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const site = opt("--site", ".");
const out = opt("--out", join(site, "_site/maker/sources.json"));
const TEXT = /\.(md|markdown|html|yml|yaml|json|css|js|mjs|xml|xsl|txt|svg|csv)$/i;
const MAX = 1 << 20;

const git = (dir, ...a) => { try { return execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
function modules(text) {
  const out = {}; let cur = null;
  for (const line of String(text || "").split("\n")) {
    const h = /^\s*\[submodule\s+"(.+)"\]/.exec(line); if (h) { cur = { name: h[1] }; continue; }
    const kv = /^\s*(\w+)\s*=\s*(.+)$/.exec(line); if (kv && cur) { cur[kv[1]] = kv[2].trim(); if (kv[1] === "path") out[cur.path] = cur; }
  }
  return out;
}
const slugRepo = (url) => { const m = /github\.com[:/]+([^/]+\/[^/.]+?)(\.git)?\/?$/.exec(url || ""); return m ? m[1] : null; };
function walk(root, prefix, into) {
  for (const name of readdirSync(root).sort()) {
    if (name === ".git") continue;
    const abs = join(root, name), rel = prefix + name, st = statSync(abs);
    if (st.isDirectory()) walk(abs, rel + "/", into);
    else if ((TEXT.test(name) || name === ".gitmodules") && st.size <= MAX) into[rel] = readFileSync(abs, "utf8");
  }
  return into;
}

// The journal's history as one packfile: every object reachable from HEAD except binary and oversized blobs.
// Real git writes it (deltified against objects in the same pack only, so it is never thin).
function packOf(dir, file) {
  const list = git(dir, "rev-list", "--objects", "HEAD");
  if (!list) return null;
  const check = spawnSync("git", ["-C", dir, "cat-file", "--batch-check=%(objecttype) %(objectname) %(objectsize) %(rest)"], { input: list + "\n", encoding: "utf8", maxBuffer: 1 << 28 });
  if (check.status !== 0) return null;
  const keep = []; let commits = 0;
  for (const line of check.stdout.split("\n")) {
    const [type, oid, size, ...rest] = line.split(" "); if (!oid) continue;
    const name = rest.join(" ");
    if (type === "blob" && !((TEXT.test(name) || /(^|\/)\.gitmodules$/.test(name)) && Number(size) <= MAX)) continue;
    if (type === "commit") commits++;
    keep.push(name ? `${oid} ${name}` : oid);
  }
  const packed = spawnSync("git", ["-C", dir, "pack-objects", "--stdout", "--delta-base-offset", "-q"], { input: keep.join("\n") + "\n", maxBuffer: 1 << 30 });
  if (packed.status !== 0) return null;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, packed.stdout);
  return { objects: keep.length, commits };
}

let journalDir = "journal";
try { const m = /^journal:\s*"?([^"\s#]+)"?/m.exec(readFileSync(join(site, "_config.yml"), "utf8")); if (m) journalDir = m[1]; } catch {}
const siteModules = existsSync(join(site, ".gitmodules")) ? modules(readFileSync(join(site, ".gitmodules"), "utf8")) : {};
const siteRepo = slugRepo(git(site, "remote", "get-url", "origin"));
const journals = [];
const root = join(site, journalDir);
for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
  const dir = join(root, name), path = `${journalDir}/${name}`;
  if (!statSync(dir).isDirectory()) continue;
  const sm = siteModules[path];
  const own = !!sm;
  const repoDir = own ? dir : site;
  const head = git(repoDir, "rev-parse", "HEAD");
  if (!head) { console.error(`maker-sources: ${path} has no checkout; skipped`); continue; }
  const inner = existsSync(join(dir, ".gitmodules")) ? modules(readFileSync(join(dir, ".gitmodules"), "utf8")) : {};
  const ls = git(repoDir, "ls-tree", "-r", "HEAD", ...(own ? [] : [path + "/"])) || "";
  const gitlinks = ls.split("\n").filter((l) => l.startsWith("160000")).map((l) => {
    const [meta, p] = l.split("\t"), rel = own ? p : p.slice(path.length + 1);
    return { path: rel, oid: meta.split(" ")[2], url: (inner[rel] || {}).url || null };
  });
  const entry = {
    name, path,
    repo: own ? slugRepo(sm.url) : siteRepo,
    branch: (own && sm.branch) || "main",
    prefix: own ? "" : path + "/",
    head, gitlinks,
  };
  const pack = own ? packOf(dir, join(dirname(out), `${name}.pack`)) : null;
  if (pack) Object.assign(entry, { pack: `${name}.pack`, objects: pack.objects, commits: pack.commits });
  else {
    const skip = new Set(gitlinks.map((g) => g.path));
    const files = {};
    walk(dir, "", files);
    for (const k of Object.keys(files)) if ([...skip].some((s) => k === s || k.startsWith(s + "/"))) delete files[k];
    entry.files = files;
  }
  journals.push(entry);
}
// The site's own layer, from the commit the site was built from.
function excludes() {
  for (const f of [join(site, "_config.yml")]) {
    let text = ""; try { text = readFileSync(f, "utf8"); } catch { continue; }
    const m = /^exclude:\s*\n((?:[ \t]*(?:-.*|#.*)?\n)+)/m.exec(text + "\n");
    if (m) return m[1].split("\n").map((l) => (/^\s*-\s*"?([^"#]+?)"?\s*(#.*)?$/.exec(l) || [])[1]).filter(Boolean);
  }
  return [];
}
const glob = (g) => new RegExp("^" + g.replace(/\/$/, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "(/|$)");
const skipSite = [...excludes(), journalDir, "_config.yml", "_site"].map(glob);
const layer = {};
for (const line of (git(site, "ls-tree", "-r", "-l", "HEAD") || "").split("\n")) {
  const m = /^(\d+) (\w+) [0-9a-f]+\s+(\S+)\t(.+)$/.exec(line); if (!m) continue;
  const [, mode, type, size, p] = m;
  if (type !== "blob" || mode === "120000" || p.split("/").some((s) => s.startsWith(".")) || skipSite.some((r) => r.test(p))) continue;
  if (!TEXT.test(p) || Number(size) > MAX) continue;
  try { layer[p] = readFileSync(join(site, p), "utf8"); } catch {}
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ journal: journalDir, site: siteRepo, layer, journals }));
console.log(`maker-sources: the site's own layer (${Object.keys(layer).length} files); ${journals.map((j) => `${j.path} (${j.pack ? `cloned: ${j.commits} commits, ${j.objects} objects` : `${Object.keys(j.files).length} files`}, ${j.gitlinks.length} ejected)`).join(", ") || "no journals"} -> ${out}`);
