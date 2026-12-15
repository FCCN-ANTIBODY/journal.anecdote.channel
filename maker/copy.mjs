// copy.mjs — a piece's public copy: rendered here, with this engine's includes and filters, into inert HTML.
//
// A copy is front matter (the keys that describe the piece, and where it came from) over the piece's rendered
// body. Whoever shows it needs no Liquid, no includes and no filters, and runs nothing from it.
import { build } from "./site.mjs";
import { split, read } from "./frontmatter.mjs";

const KEEP = ["title", "author", "date", "tags", "re"];
const CLAIMS = /^(layout|permalink|redirect_from|redirect_to)\s*:.*(\r?\n[ \t-].*)*\r?\n?/gm;
const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const line = (k, v) => `${k}: ${JSON.stringify(v)}`;

// files: the journal's repository (path -> text|bytes); piece: its folder. source: the commit the copy is of.
export async function makeCopy(files, piece, { journal, source = "", mount = "journal/" + journal, siteConfig = {}, layer = {}, made = new Date().toISOString() } = {}) {
  const at = piece + "/index.md";
  const src = files.get(at);
  if (typeof src !== "string") throw new Error(`no piece at ${at}`);
  const { yaml, body } = split(src);
  const only = new Map([[at, "---\n" + yaml.replace(CLAIMS, "") + "\nlayout: public-copy\n---\n" + body]]);
  for (const [p, v] of files) if (p.startsWith(piece + "/") && p !== at) only.set(p, v);
  const { site, gaps } = await build(only, { mount, siteConfig, layer: { ...layer, "_layouts/public-copy.html": "{{ content }}" } });
  const out = site[`_site/${mount}/${piece}/index.html`];
  if (out == null) throw new Error(`${piece} did not render`);
  const html = String(out).replace(new RegExp(`(href|src)="/${mount.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "g"), '$1="../');
  const data = read(yaml);
  const head = [];
  for (const k of KEEP) {
    if (data[k] == null || data[k] === "") continue;
    head.push(line(k, k === "date" ? day(data[k]) : k === "tags" ? [].concat(data[k]).map(String) : String(data[k])));
  }
  head.push(line("journal", journal), line("piece", piece), line("source", source), line("made", made));
  return { text: `---\n${head.join("\n")}\n---\n${html.trim()}\n`, gaps };
}

// The other end: a copy's front matter is one key per line, each value JSON.
export function readCopy(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(text));
  if (!m) throw new Error("not a copy: no front matter");
  const data = {};
  for (const l of m[1].split(/\r?\n/)) {
    const kv = /^([a-z_]+): (.*)$/.exec(l);
    if (!kv) throw new Error(`not a copy: ${l}`);
    data[kv[1]] = JSON.parse(kv[2]);
  }
  for (const k of ["journal", "piece", "source"]) if (typeof data[k] !== "string" || !data[k]) throw new Error(`not a copy: no ${k}`);
  return { data, html: String(text).slice(m[0].length) };
}
