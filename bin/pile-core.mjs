// bin/pile-core.mjs — what the journal's pile tools must agree on byte for byte, in one place.
//
// A journal can keep its own text in a data pile: one drop source per piece, each chunk of the body sealed
// under its own key. The sealing, the chain, the signatures and the opening are data-pile's (bin/drop-pack,
// bin/feed-open.mjs; mounted at .pile-engine/). This module does NO cryptography. It holds the journal's half:
//
//   the grid      content-defined: every paragraph break cuts; inside a paragraph a cut falls at a word gap
//                 where a gear hash of the preceding bytes hits a mask, bounded by MIN and MAX. Cuts depend
//                 only on nearby bytes, so an edit disturbs the chunks around it and nothing else: the rest
//                 keep their block, their hash and their published key. The grid is the format's, never the
//                 author's; changing these numbers re-chunks every journal, so they are not per piece.
//   the snap      a redaction snaps OUTWARD to whole chunks, with a floor of two. What a person paints is a
//                 lower bound; the grid decides the rest, and the person sees exactly what it makes them hide.
//   pad/v1        u32 big-endian true length, the bytes, zeros to a multiple of PAD. data-pile seals it
//                 (drop-pack --pad) and unpads it (every reader); here only to name a chunk by its padded
//                 digest, which is what a writer's keyring is keyed by.
//   the mirror    compose(): disclosed chunks verbatim, each withheld run as ONE include tag (withheld.html).
//   pile.yml      the few fields the tools read, and where a source's files are addressed (layout).
//
// Pure, node and browser. A writer and a reader that disagree on any of this produce a disclosure bug, not a
// display bug, which is why it is one file (the same reason _plugins/media_map.rb is).

export const GRID = { min: 48, avg: 128, max: 384, para: true };
export const PAD = 32;

const enc = new TextEncoder(), dec = new TextDecoder();
const MASK = (1 << Math.round(Math.log2(GRID.avg - GRID.min))) - 1;
// a fixed pseudo-random table, so the grid is the same everywhere it is computed
const GEAR = Array.from({ length: 256 }, (_, i) => { let x = (i + 1) * 2654435761 >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return x >>> 0; });

export function grid(text) {
  const b = enc.encode(text), cuts = [0];
  let start = 0, h = 0;
  for (let i = 0; i < b.length; i++) {
    h = ((h << 1) + GEAR[b[i]]) >>> 0;              // gear hash: depends on the last ~32 bytes only
    const len = i + 1 - start;
    if (b[i] === 10 && b[i + 1] === 10) { i++; cuts.push(i + 1); start = i + 1; h = 0; continue; }   // "\n\n" always cuts, after both
    if (len < GRID.min) continue;
    const gap = b[i] === 32;
    if ((gap && (h & MASK) === 0) || (len >= GRID.max && gap) || len >= GRID.max * 2) { cuts.push(i + 1); start = i + 1; h = 0; }
  }
  if (cuts[cuts.length - 1] !== b.length) cuts.push(b.length);
  const chunks = [];
  for (let i = 0; i < cuts.length - 1; i++) chunks.push(dec.decode(b.subarray(cuts[i], cuts[i + 1])));
  return chunks;
}

// [first, last] chunk indexes covering the byte span [from, to) of the body, at least K chunks wide.
export function snap(chunks, from, to, K = 2) {
  let at = 0, first = -1, last = -1;
  chunks.forEach((c, i) => { const n = enc.encode(c).length; if (at + n > from && at < to) { if (first < 0) first = i; last = i; } at += n; });
  if (first < 0) throw new Error("snap: the span covers no chunk");
  while (last - first + 1 < K && last - first + 1 < chunks.length) last < chunks.length - 1 ? last++ : first--;
  return [first, last];
}

// The pad a block was sealed under. data-pile records it on the entry (`pad: Q`, inside the signed entries).
// A pile graduated before that field existed records it only on its revisions (`pad: 32`); a reader then takes
// the revision's word for it. That is safe to guess: unpadding is strict (length prefix, then only zeros), so a
// wrong guess fails loudly rather than producing text.
export const withPad = (entry, rev) => entry.pad || !rev?.pad ? entry : { ...entry, pad: rev.pad };

export function pad(bytes, q = PAD) {
  const b = typeof bytes === "string" ? enc.encode(bytes) : bytes;
  const out = new Uint8Array(Math.ceil((4 + b.length) / q) * q);
  new DataView(out.buffer).setUint32(0, b.length);
  out.set(b, 4);
  return out;
}

// `chunks[i]` is a disclosed chunk's text, or null inside a withheld run. `runs` are core.json's withheld runs:
// { from, to, bytes, ends }; ends = "paragraph" when the run's last chunk closed a paragraph, so the tag keeps
// the break (or the next paragraph would glue on).
export const WITHHELD = /\{% include withheld\.html chunks=\d+ bytes=\d+ %\}/;
export function compose(chunks, runs = []) {
  let out = "";
  for (let i = 0; i < chunks.length; i++) {
    const run = runs.find((r) => r.from === i);
    if (run) {
      out += `{% include withheld.html chunks=${run.to - run.from + 1} bytes=${run.bytes} %}` + (run.ends === "paragraph" ? "\n\n" : " ");
      i = run.to;
      continue;
    }
    if (chunks[i] == null) throw new Error(`compose: chunk ${i} is neither disclosed nor in a withheld run`);
    out += chunks[i];
  }
  return out;
}

export function splitFront(src) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(src);
  return m ? { front: m[0], body: src.slice(m[0].length) } : { front: "", body: src };
}

// A git ref segment from a file name: what an exhibit's source is called. Lowercase, [a-z0-9._-] only.
export function refSlug(name) {
  return name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|[-.]+$/g, "").replace(/\.lock$/, "-lock");
}

// ---- pile.yml ---------------------------------------------------------------------------------------------
// Only the fields the tools read; the rest of the file (its comments above all) belongs to the owner and is
// never rewritten. A flat YAML subset on purpose: no dependency, the same reading in node and a browser.
export function readPileYml(src) {
  const scalar = (k) => { const m = new RegExp(`^${k}:\\s*"?([^"#\\n]*?)"?\\s*(#.*)?$`, "m").exec(src); return m ? m[1] : null; };
  const nested = (block, k) => { const b = new RegExp(`^${block}:\\n((?:[ \\t]+.*\\n?)*)`, "m").exec(src); if (!b) return null; const m = new RegExp(`^\\s+${k}:\\s*"([^"]*)"`, "m").exec(b[1]); return m ? m[1] : null; };
  const g = /^grid:\s*\{\s*min:\s*(\d+),\s*avg:\s*(\d+),\s*max:\s*(\d+)\s*\}/m.exec(src);
  return {
    schema: scalar("schema"),
    layout: scalar("layout") || "branches",
    age_recipient: scalar("age_recipient"),
    signer: scalar("signer"),
    text: nested("sources", "text") || nested("refs", "text") || "pile/<Piece>/text",
    grid: g ? { min: +g[1], avg: +g[2], max: +g[3] } : null,
    pad: scalar("pad") ? +scalar("pad") : null,
    pieces: [...src.matchAll(/^  - "(.+)"$/gm)].map((m) => m[1]),
  };
}
// The policy a pile.yml declares must be this module's, or the tools would cut a different grid than the one
// the journal was sealed under.
export function checkPolicy(yml) {
  if (yml.grid && (yml.grid.min !== GRID.min || yml.grid.avg !== GRID.avg || yml.grid.max !== GRID.max))
    throw new Error(`pile.yml declares grid ${JSON.stringify(yml.grid)}; these tools cut ${JSON.stringify(GRID)}`);
  if (yml.pad != null && yml.pad !== PAD) throw new Error(`pile.yml declares pad ${yml.pad}; these tools pad to ${PAD}`);
}
// Rewrite only the `pieces:` list, leaving every other byte of the owner's file where it was.
export function setPieces(src, pieces) {
  const list = "pieces:\n" + pieces.map((p) => `  - "${p}"`).join("\n") + "\n";
  return /^pieces:\n(?:  - .*\n?)*/m.test(src) ? src.replace(/^pieces:\n(?:  - .*\n?)*/m, list) : src.replace(/\n?$/, "\n") + list;
}

// Where a source's file lives. A source is named like "pile/Momentary/text". In the FOLDED layout every source
// is a directory on the journal's own branch; in the BRANCHES layout every source is a branch of its own. Either
// way an address is a (ref, path) pair, and the origin that serves it is the reader's choice.
export const sourceOf = (yml, piece) => yml.text.replace("<Piece>", piece);
export function address(yml, mainRef, source, path) {
  return yml.layout === "folded" ? [mainRef, `${source}/${path}`] : [source, path];
}
