#!/usr/bin/env node
// seal a journal's text into its own data pile. The Graduate verb.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { GRID, PAD, grid, pad, splitFront, readPileYml, checkPolicy, sourceOf, WITHHELD } from "./pile-core.mjs";
import { parseArgs, pileEngine, sha256hex, ageOpen } from "./pile-node.mjs";

const opt = parseArgs(process.argv.slice(2), { flags: ["unsigned"], multi: ["piece"] });
const die = (m) => { console.error("pile-graduate: " + m); process.exit(2); };
if (!opt.site || !opt.keyring) die("--site and --keyring are required");
if (!opt.sign && !opt.unsigned) die("--sign KEY is required (or --unsigned, for a dev pile only)");
const site = resolve(opt.site), textRoot = resolve(opt.text || site), pileRoot = resolve(opt["pile-root"] || site);
const dp = await pileEngine(opt["pile-engine"], site);

const yml = readPileYml(readFileSync(join(site, "pile.yml"), "utf8"));
checkPolicy(yml);
const recipient = readFileSync(join(site, "keys/pile.age.pub"), "utf8").trim();
if (yml.age_recipient && yml.age_recipient !== recipient) die(`pile.yml names ${yml.age_recipient} but keys/pile.age.pub is ${recipient}`);
const keyring = existsSync(opt.keyring) ? JSON.parse(readFileSync(opt.keyring, "utf8")) : {};

// Every directory holding an index.md, except dot/underscore dirs, the pile itself, and a hydrated submodule.
const isPiece = (n) => !/^[._]/.test(n) && n !== "pile" && statSync(join(textRoot, n)).isDirectory()
  && existsSync(join(textRoot, n, "index.md")) && !existsSync(join(textRoot, n, ".git"));
const pieces = opt.piece.length ? opt.piece : readdirSync(textRoot).filter(isPiece).sort();

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const revisionsOf = (dir) => existsSync(join(dir, "revisions")) ? readdirSync(join(dir, "revisions")).filter((f) => /^\d{4}\.json$/.test(f)).sort() : [];

// What the keyring does not know, the pile can tell a writer holding the identity: open each block, pad it again.
async function learn(dir, ring, entries) {
  const known = new Set(Object.values(ring).map((v) => v.hash));
  const missing = entries.filter((e) => !known.has(e.this_hash));
  if (!missing.length) return 0;
  if (!opt.identity) die(`${dir}: the keyring knows ${entries.length - missing.length} of ${entries.length} blocks; pass --identity to rebuild it from the pile (or the next seal duplicates blocks)`);
  for (const e of missing) {
    const k = ageOpen(opt.identity, join(dir, "inbox", e.key));
    const plain = await dp.openDisclosed(e, k, new Uint8Array(readFileSync(join(dir, "inbox", e.block))));
    ring[await sha256hex(e.pad ? pad(plain, e.pad) : plain)] = { hash: e.this_hash, k, size: statSync(join(dir, "inbox", e.block)).size };
  }
  return missing.length;
}

const report = [];
const enc = new TextEncoder();
for (const piece of pieces) {
  const source = sourceOf(yml, piece), dir = join(pileRoot, source);
  const { body } = splitFront(readFileSync(join(textRoot, piece, "index.md"), "utf8"));
  if (WITHHELD.test(body)) die(`${piece}/index.md is a published mirror (it carries a withheld tag); graduate from the true text with --text`);
  const chunks = grid(body);
  if (chunks.join("") !== body) die(`the grid lost bytes in ${piece}`);

  const ring = keyring[source] ??= {};
  const manifestPath = join(dir, "inbox/manifest.json");
  const prior = existsSync(manifestPath) ? json(manifestPath).entries : [];
  const learned = await learn(dir, ring, prior);

  const digests = [];
  for (const c of chunks) digests.push(await sha256hex(pad(enc.encode(c))));
  const fresh = [...new Set(digests.filter((d) => !ring[d]))];
  if (fresh.length) {
    const work = mkdtempSync(join(tmpdir(), "pile-graduate-"));
    try {
      const files = fresh.map((d, i) => { const f = join(work, String(i).padStart(6, "0")); writeFileSync(f, chunks[digests.indexOf(d)]); return f; });
      mkdirSync(dir, { recursive: true });
      execFileSync(dp.dropPack, ["--dir", dir, "--recipient", recipient, ...(opt.sign ? ["--sign", resolve(opt.sign)] : []),
        "--name-by-hash", "--pad", String(PAD), ...files], { stdio: ["ignore", "ignore", "inherit"] });
    } finally { rmSync(work, { recursive: true, force: true }); }
    const sealed = json(manifestPath).entries.slice(prior.length);
    if (sealed.length !== fresh.length) die(`${piece}: drop-pack sealed ${sealed.length} block(s) for ${fresh.length} chunk(s)`);
    sealed.forEach((e, i) => {
      ring[fresh[i]] = { hash: e.this_hash, ...(opt.identity ? { k: ageOpen(opt.identity, join(dir, "inbox", e.key)) } : {}),
        size: statSync(join(dir, "inbox", e.block)).size };
    });
  }
  const blocks = digests.map((d) => ring[d].hash);

  const revs = revisionsOf(dir);
  const last = revs.length ? json(join(dir, "revisions", revs[revs.length - 1])) : null;
  if (last && JSON.stringify(last.blocks) === JSON.stringify(blocks)) {
    report.push({ piece, blocks: blocks.length, new_blocks: fresh.length, learned, revision: revs[revs.length - 1], unchanged: true });
    continue;
  }
  const rev = `${String(revs.length).padStart(4, "0")}.json`;
  mkdirSync(join(dir, "revisions"), { recursive: true });
  writeFileSync(join(dir, "revisions", rev), JSON.stringify({ schema: "core.revision/v1", source, grid: GRID, pad: PAD, blocks }, null, 1) + "\n");
  report.push({ piece, blocks: blocks.length, new_blocks: fresh.length, learned, revision: rev });
}
writeFileSync(opt.keyring, JSON.stringify(keyring));

console.log(JSON.stringify({
  pieces: report.length,
  changed: report.filter((r) => !r.unchanged).map((r) => `${r.piece} -> revisions/${r.revision} (${r.new_blocks} new of ${r.blocks})`),
  unchanged: report.filter((r) => r.unchanged).length,
  blocks: report.reduce((n, r) => n + r.blocks, 0),
  new_blocks: report.reduce((n, r) => n + r.new_blocks, 0),
  keyring_learned: report.reduce((n, r) => n + r.learned, 0),
}, null, 2));
