#!/usr/bin/env node
// Write the site's journals as the maker's starting point: _site/maker/sources.json.
//
//   node <engine>/bin/maker-sources.mjs [--site DIR] [--out FILE]      (bin/build.sh runs it after Jekyll)
//
// For every author mounted under the journal dir (`journal:` in _config.yml, default journal/), it records
// the text the author's repository holds and where that repository is, so a writer's phone can start from
// exactly what the site was built from and send changes back to the same place:
//
//   { journal, journals: [{ name, path, repo, branch, prefix, head, files: {path: text}, gitlinks, submodules }] }
//
// A mount that is a submodule is its own repository (prefix ""); a plain directory is part of the site's
// repository (prefix "journal/<name>/"). Ejected pieces stay gitlinks: their text is in their own
// repositories. Binary files (exhibits) are left out; the maker's preview takes them from the live site.
// Everything here is already public in those repositories; this only puts it on the site's own origin.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";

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
  const skip = new Set(gitlinks.map((g) => g.path));
  const files = {};
  walk(dir, "", files);
  for (const k of Object.keys(files)) if ([...skip].some((s) => k === s || k.startsWith(s + "/"))) delete files[k];
  journals.push({
    name, path,
    repo: own ? slugRepo(sm.url) : siteRepo,
    branch: (own && sm.branch) || "main",
    prefix: own ? "" : path + "/",
    head, files, gitlinks,
  });
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ journal: journalDir, site: siteRepo, journals }));
console.log(`maker-sources: ${journals.map((j) => `${j.path} (${Object.keys(j.files).length} files, ${j.gitlinks.length} ejected)`).join(", ") || "no journals"} -> ${out}`);
