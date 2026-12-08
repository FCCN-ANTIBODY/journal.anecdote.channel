#!/usr/bin/env node
// bin/pile-publish.mjs — choose what a journal's pile discloses, and write it where a builder looks. The Publish verb.
//
//   node bin/pile-publish.mjs --site DIR (--keyring FILE | --identity FILE)
//        [--text DIR] [--pile-root DIR] [--pile-engine DIR] [--piece NAME]...
//        [--withhold "<Piece>|<phrase>|<why>"]...
//
// Publishing never seals and never re-encrypts. For each piece it takes its source's LATEST revision and writes:
//
//   <Piece>/core.json   ref, the pinned revision (and its sha256) and manifest digest, every disclosed key by
//                       block hash, and each withheld run's outline and reason
//   <Piece>/index.md    only when something is withheld (or was, and no longer is): the mirror, each withheld
//                       run as one {% include withheld.html %} tag. The true text stays with the writer (--text).
//   pile.yml            only its `pieces:` list; every other line is the owner's
//
// Before it writes anything it opens EVERY block of the revision, withheld ones included, and checks it against
// the true text: the pile is the authority, and a piece edited since it graduated is refused, not published.
//
// --withhold paints a phrase. It SNAPS OUTWARD to whole chunks, with a floor of two, and the console shows the
// writer exactly what the grid makes them hide, because that boundary is a decision, not a setting. The painted
// length is not published (it is the number the grid exists to blur). The reason is: it is the part only a
// person brings, and a redaction without one is refused.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { grid, snap, compose, splitFront, readPileYml, setPieces, checkPolicy, sourceOf, WITHHELD, withPad } from "./pile-core.mjs";
import { parseArgs, pileEngine, sha256hex, ageOpen } from "./pile-node.mjs";

const opt = parseArgs(process.argv.slice(2), { multi: ["withhold", "piece"] });
const die = (m) => { console.error("pile-publish: " + m); process.exit(2); };
if (!opt.site || !(opt.keyring || opt.identity)) die("--site, and --keyring or --identity, are required");
const site = resolve(opt.site), textRoot = resolve(opt.text || site), pileRoot = resolve(opt["pile-root"] || site);
const dp = await pileEngine(opt["pile-engine"], site);
const ymlPath = join(site, "pile.yml"), ymlSrc = readFileSync(ymlPath, "utf8"), yml = readPileYml(ymlSrc);
checkPolicy(yml);
const keyring = opt.keyring && existsSync(opt.keyring) ? JSON.parse(readFileSync(opt.keyring, "utf8")) : {};

const withholds = opt.withhold.map((w) => {
  const [piece, phrase, why] = w.split("|");
  if (!piece || !phrase || !why?.trim()) die(`--withhold "${w}": needs Piece|phrase|why; a redaction without a reason is not accepted`);
  return { piece, phrase, why: why.trim() };
});

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const graduated = (p) => existsSync(join(pileRoot, sourceOf(yml, p), "revisions"));
const found = existsSync(textRoot) ? readdirSync(textRoot).filter((n) => !/^[._]/.test(n) && n !== "pile" && existsSync(join(textRoot, n, "index.md"))) : [];
const pieces = (opt.piece.length ? opt.piece : [...new Set([...found, ...yml.pieces])]).filter(graduated).sort();
for (const w of withholds) if (!pieces.includes(w.piece)) die(`--withhold names ${w.piece}, which has not graduated`);

const enc = new TextEncoder(), decisions = [], written = [];
for (const piece of pieces) {
  const source = sourceOf(yml, piece), dir = join(pileRoot, source);
  const revs = readdirSync(join(dir, "revisions")).filter((f) => /^\d{4}\.json$/.test(f)).sort();
  const revPath = "revisions/" + revs[revs.length - 1];
  const revRaw = readFileSync(join(dir, revPath)), rev = JSON.parse(revRaw);
  const manifest = json(join(dir, "inbox/manifest.json"));
  const byHash = new Map(manifest.entries.map((e) => [e.this_hash, e]));
  const ring = new Map(Object.values(keyring[source] || {}).map((v) => [v.hash, v.k]));
  const keyOf = (h) => ring.get(h) || (opt.identity ? ageOpen(opt.identity, join(dir, "inbox", byHash.get(h).key)) : die(`${piece}: no key for ${h} (keyring incomplete; pass --identity)`));

  const trueSrc = readFileSync(join(textRoot, piece, "index.md"), "utf8");
  const { front, body } = splitFront(trueSrc);
  if (WITHHELD.test(body)) die(`${piece}: ${textRoot}/${piece}/index.md is a published mirror; pass the true text with --text`);
  const chunks = grid(body);
  if (chunks.length !== rev.blocks.length) die(`${piece}: the text has changed since it graduated (${chunks.length} chunks, ${revPath} holds ${rev.blocks.length}); graduate first`);
  const keys = {};
  for (let i = 0; i < chunks.length; i++) {
    const h = rev.blocks[i], e = byHash.get(h);
    if (!e) die(`${piece}: ${revPath} names ${h}, which the signed manifest does not hold`);
    keys[h] ??= keyOf(h);
    const got = new TextDecoder().decode(await dp.openDisclosed(withPad(e, rev), keys[h], new Uint8Array(readFileSync(join(dir, "inbox", e.block)))));
    if (got !== chunks[i]) die(`${piece}: chunk ${i} is not what the pile sealed; graduate first`);
  }

  const runs = [];
  for (const w of withholds.filter((w) => w.piece === piece)) {
    const at = body.indexOf(w.phrase);
    if (at < 0) die(`${piece}: phrase not found: ${w.phrase}`);
    const from = enc.encode(body.slice(0, at)).length, to = from + enc.encode(w.phrase).length;
    const [a, b] = snap(chunks, from, to, 2);
    if (runs.some((r) => a <= r.to + 1 && b >= r.from - 1)) die(`${piece}: "${w.phrase}" snaps onto a run already withheld; paint the two as one`);
    const bytes = rev.blocks.slice(a, b + 1).reduce((n, h) => n + statSync(join(dir, "inbox", byHash.get(h).block)).size, 0);
    runs.push({ from: a, to: b, bytes, ends: /\n\n$/.test(chunks[b]) ? "paragraph" : "inline", why: w.why });
    decisions.push({ piece, why: w.why, painted_bytes: to - from, withheld_chunks: b - a + 1,
      withheld_true_bytes: enc.encode(chunks.slice(a, b + 1).join("")).length, published_outline_bytes: bytes,
      what_you_hide: chunks.slice(a, b + 1).join("").replace(/\n/g, "⏎") });
  }
  runs.sort((x, y) => x.from - y.from);
  const inRun = (i) => runs.some((r) => i >= r.from && i <= r.to);
  const disclosed = {};
  rev.blocks.forEach((h, i) => { if (!inRun(i) && !(h in disclosed)) disclosed[h] = keys[h]; });
  // a block withheld in one place and shown in another would be disclosed by its other occurrence
  rev.blocks.forEach((h, i) => { if (inRun(i) && h in disclosed) die(`${piece}: chunk ${i} is withheld, but the same chunk is shown elsewhere in the piece; widen the run`); });

  const corePath = join(site, piece, "core.json");
  const old = existsSync(corePath) ? json(corePath) : {};
  const core = { schema: "core/v1",
    text: { ref: source, revision: revPath, revision_sha256: await sha256hex(revRaw), manifest_digest: manifest.head.digest,
            blocks: rev.blocks.length, disclosed, withheld: runs },
    exhibits: old.exhibits || {} };
  const out = JSON.stringify(core, null, 1) + "\n";
  if (!existsSync(corePath) || readFileSync(corePath, "utf8") !== out) { writeFileSync(corePath, out); written.push(`${piece}/core.json`); }

  const sitePath = join(site, piece, "index.md");
  const mirror = runs.length ? front + compose(chunks.map((c, i) => inRun(i) ? null : c), runs) : trueSrc;
  if (readFileSync(sitePath, "utf8") !== mirror) { writeFileSync(sitePath, mirror); written.push(`${piece}/index.md`); }
}

const listed = setPieces(ymlSrc, [...new Set([...yml.pieces, ...pieces])].sort());
if (listed !== ymlSrc) { writeFileSync(ymlPath, listed); written.push("pile.yml"); }
console.log(JSON.stringify({ pieces: pieces.length, written, decisions }, null, 2));
