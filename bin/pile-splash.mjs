#!/usr/bin/env node
// bin/pile-splash.mjs — the builder's side of a journal's pile: from nothing but the journal's address, request
// every resource, prove it, and write the journal as a tree a build renders. A build-time pre-pass; no plugin.
//
//   node bin/pile-splash.mjs --origin <dir:PATH | git:GITDIR | https://raw.githubusercontent.com> --out DIR
//        [--repo owner/name] [--ref main] [--layout folded|branches] [--signer SHA256:…] [--pile-engine DIR]
//        [--concurrency 16] [--keep-going]
//
// "Nothing prepared" means exactly this: no cache, no bundle, no index, no token. The only entry point is
// pile.yml on --ref. From there, per piece: <Piece>/index.md and <Piece>/core.json from --ref, then the source's
// signed manifest, the revision core.json pins, and EVERY block, withheld ones included, so the whole chain
// verifies (data-pile feed-open verifyFeed; the head signature by ssh-keygen against keys/drop.signers) and each
// withheld run's published outline is checked against ciphertext that exists. Disclosed blocks are opened with
// data-pile's openDisclosed, which checks each key against its commitment before decrypting.
//
// It writes <out>/tree/<Piece>/index.md = front matter + the body COMPOSED FROM THE PILE (not the site's copy),
// and <out>/report.json: per piece, who signed it, whether the site's index.md equals what the pile says, and
// whether the pile has moved on since core.json pinned it; and the whole request trace. It edits nothing. It
// exits non-zero if any piece fails to prove, unless --keep-going.
//
// Where a source's files are is pile.yml's `layout`: folded (directories on --ref) or branches (a ref each).
// --layout overrides it, for a pile.yml written before it said.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { compose, splitFront, readPileYml, checkPolicy, address, withPad } from "./pile-core.mjs";
import { parseArgs, pileEngine, sshVerifier, openOrigin, pool, sha256hex } from "./pile-node.mjs";

const opt = parseArgs(process.argv.slice(2), { flags: ["keep-going"] });
const die = (m) => { console.error("pile-splash: " + m); process.exit(2); };
if (!opt.origin || !opt.out) die("--origin and --out are required");
const ref = opt.ref || "main";
const dp = await pileEngine(opt["pile-engine"], opt.origin.startsWith("dir:") ? opt.origin.slice(4) : ".");
const origin = openOrigin(opt.origin, { repo: opt.repo, mainRef: ref });
const { fetchOne, stats } = pool(origin.get, +(opt.concurrency || 16));
const need = async (kind, r, p) => { const b = await fetchOne(kind, r, p); if (!b) throw new Error(`missing ${r}:${p}`); return b; };
const text = (b) => new TextDecoder().decode(b);

const t0 = performance.now();
const yml = readPileYml(text(await need("site", ref, "pile.yml")));
checkPolicy(yml);
if (opt.layout) yml.layout = opt.layout;
const signer = sshVerifier(text(await need("site", ref, "keys/drop.signers")));
if (yml.signer && yml.signer !== signer.fingerprint) die(`pile.yml names signer ${yml.signer} but keys/drop.signers is ${signer.fingerprint}`);
if (opt.signer && opt.signer !== signer.fingerprint) die(`signer ${signer.fingerprint} is not the one you pinned (${opt.signer})`);
const at = (source, path) => address(yml, ref, source, path);

async function source(core) {
  const [mraw, rraw] = await Promise.all([need("pile", ...at(core.ref, "inbox/manifest.json")), need("pile", ...at(core.ref, core.revision))]);
  if ((await sha256hex(rraw)) !== core.revision_sha256) throw new Error(`${core.ref}: ${core.revision} is not the revision core.json pinned`);
  const manifest = JSON.parse(text(mraw)), rev = JSON.parse(text(rraw));
  const byHash = new Map(manifest.entries.map((e) => [e.this_hash, e]));
  const blocks = {};
  await Promise.all([...new Set(rev.blocks)].map(async (h) => {
    const e = byHash.get(h);
    if (!e) throw new Error(`${core.ref}: the revision names ${h}, which the signed manifest does not hold`);
    blocks[e.block] = await need("pile", ...at(core.ref, "inbox/" + e.block));
  }));
  const v = await dp.verifyFeed({ manifest, blocks, source: "drop", verifySignature: signer.verifySignature, partial: true });
  if (!v.ok) throw new Error(`${core.ref}: ${v.reason}`);
  return { rev, blocks, byHash, v, movedOn: manifest.head.digest !== core.manifest_digest };
}

const report = {};
await Promise.all(yml.pieces.map(async (piece) => {
  const r = report[piece] = {};
  try {
    const [src, coreRaw] = await Promise.all([need("site", ref, `${piece}/index.md`), need("site", ref, `${piece}/core.json`)]);
    const core = JSON.parse(text(coreRaw)).text;
    const s = await source(core);
    const runs = core.withheld || [];
    const inRun = (i) => runs.some((w) => i >= w.from && i <= w.to);
    for (const w of runs) {
      const real = s.rev.blocks.slice(w.from, w.to + 1).reduce((n, h) => n + s.blocks[s.byHash.get(h).block].length, 0);
      if (real !== w.bytes) throw new Error(`withheld run ${w.from}-${w.to} claims ${w.bytes} bytes; the pile holds ${real}`);
    }
    const chunks = await Promise.all(s.rev.blocks.map(async (h, i) => {
      if (inRun(i)) return null;
      const k = core.disclosed[h];
      if (!k) throw new Error(`chunk ${i} is neither disclosed nor withheld`);
      const e = s.byHash.get(h);
      return text(await dp.openDisclosed(withPad(e, s.rev), k, s.blocks[e.block]));
    }));
    const body = compose(chunks, runs);
    const { front, body: onSite } = splitFront(text(src));
    const out = join(opt.out, "tree", piece, "index.md");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, front + body);
    Object.assign(r, { signed_by: s.v.signed.by, blocks: s.rev.blocks.length, complete: s.v.complete, withheld_runs: runs.length,
      site_matches_pile: onSite === body, pile_moved_on: s.movedOn });
  } catch (e) { r.error = String(e.message || e); }
}));
origin.close(); signer.close();

const vals = Object.values(report);
const summary = {
  origin: opt.origin, ref, layout: yml.layout, ms: Math.round(performance.now() - t0),
  requests: stats.requests, bytes: stats.bytes, byKind: stats.byKind,
  pieces: yml.pieces.length, verified: vals.filter((r) => !r.error).length,
  errors: Object.fromEntries(Object.entries(report).filter(([, r]) => r.error).map(([p, r]) => [p, r.error])),
  site_mismatch: Object.keys(report).filter((p) => report[p].site_matches_pile === false),
  withheld: Object.keys(report).filter((p) => report[p].withheld_runs),
  pile_moved_on: Object.keys(report).filter((p) => report[p].pile_moved_on),
  signer: signer.fingerprint,
};
mkdirSync(opt.out, { recursive: true });
writeFileSync(join(opt.out, "report.json"), JSON.stringify({ summary, pieces: report }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 2));
process.exit(Object.keys(summary.errors).length && !opt["keep-going"] ? 1 : 0);
