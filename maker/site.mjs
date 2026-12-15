// site.mjs — build a commit into a site and stage it as this origin's own pages.
//
// The writer's repository is a journal's own: pieces at its root. The Journal engine is MOUNTED around it
// at build time, the way a node mounts .journal-engine and the journal at journal/<name>/, with the site's
// own settings (site.json, rendered by the site's Jekyll) layered over the engine's. Nothing of the engine is
// ever committed into the writer's history.
//
// Staging writes every built file into one Cache Storage bucket. The service worker (/maker-sw.js) answers
// the maker's preview frame from it, and only that frame: the live site stays the live site.
import { buildSite } from "./vendor/jekyll-enough/build.mjs";
import { parse as parseYaml } from "./vendor/jekyll-enough/yaml.mjs";
import { render as renderLiquid } from "./vendor/jekyll-enough/liquid.mjs";
import { render as markdownMore } from "./vendor/press/markdown-more.mjs";
import { filesAt } from "./vendor/git-enough/read.mjs";

export const STAGE = "maker-staged";   // the service worker reads the same name
const TEXT = /\.(md|markdown|html|yml|yaml|json|css|js|xml|xsl|txt|svg)$/i;
const dec = new TextDecoder();

let engine = null;
export async function loadEngine() {
  if (!engine) engine = await (await fetch(new URL("./engine.json", import.meta.url))).json();
  return engine;
}

// _plugins/antibody.rb, ported. Also url_encode, which the engine's root.html uses and jekyll-enough lacks.
export const filters = {
  antibody_data_key: (u) => String(u ?? "").replace(/'/g, "").replace(/\.md$/, "").replace(/^\/?publish\//, "journal/").replace(/\//g, ""),
  antibody_domain: (u) => { try { return new URL(String(u)).host; } catch { return String(u ?? "").replace(/^https?:\/\//, "").split("/")[0]; } },
  antibody_unscheme: (u, mode = "link") => String(u ?? "").replace(/^https?:/, mode === "label" ? ":" : ""),
  url_encode: (s) => encodeURIComponent(String(s ?? "")).replace(/%20/g, "+"),
  prepend: (s, p) => String(p ?? "") + String(s ?? ""),
};

// kramdown's typographer and jekyll-link-attributes, as a pass after the markdown plug, so the preview
// reads like the live journal. Only text outside tags is touched.
function typeset(html) {
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith("<")) return /^<a\s[^>]*href="(https?:)?\/\//.test(part) && !/\brel=/.test(part) ? part.replace(/^<a\s/, '<a rel="external nofollow noopener" target="_blank" ') : part;
    return part.replace(/(^|[\s(\[{"'])"/g, "$1“").replace(/"/g, "”").replace(/(\w)'/g, "$1’").replace(/'/g, "‘");
  }).join("");
}
const renderMarkdown = (src) => typeset(markdownMore(src));

export function filesOf(repo, commit) {
  const files = new Map(), gitlinks = [];
  if (!commit) return { files, gitlinks };
  for (const f of filesAt(repo.objects, commit)) {
    if (f.mode === "160000") { gitlinks.push({ path: f.path, oid: f.oid }); continue; }
    const o = repo.objects.get(f.oid);
    if (o) files.set(f.path, o.content);   // a binary the clone left out: the preview takes it from the live site
  }
  return { files, gitlinks };
}

// Build the whole site for `files` (path -> bytes|string, relative to the journal's repository), the way the
// site's own build lays it out: the site's layer (its own pages, includes and data, from sources.json), then
// this engine's files over it (bin/sync.sh copies them in last), then the journal at its mount.
// Returns { site, gaps, ms }.
const globRe = (g) => new RegExp("^" + String(g).replace(/\/$/, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "(/|$)");
export async function build(files, { mount = "journal/writer", siteConfig = {}, layer = {} } = {}) {
  const eng = await loadEngine();
  const config = { ...parseYaml(eng.config), ...siteConfig };
  const excluded = (Array.isArray(config.exclude) ? config.exclude : []).map(globRe);
  const tree = { ...layer, ...eng.files, "_config.yml": "\0layered" };
  const authors = new Set();
  const binary = {};
  for (const [path, content] of files) {
    const at = `${mount}/${path}`;
    if (excluded.some((r) => r.test(at))) continue;
    if (typeof content === "string" || TEXT.test(path)) {
      const text = typeof content === "string" ? content : dec.decode(content);
      tree[at] = text;
      const a = /^author:\s*"?([^"\n]+)"?\s*$/m.exec(text); if (a) authors.add(a[1].trim());
    } else binary[at] = content;
  }
  // the site's own partials come with its layer; a site that has none gets them blank rather than a gap
  for (const a of authors) tree[`_includes/contact/${a.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.md`] ??= "";
  for (const k of ["_includes/constitution/readme.md", "_includes/constitution/license.md"]) tree[k] ??= "";
  const gaps = [];
  const t0 = performance.now();
  const time = new Date().toISOString();
  const site = buildSite(tree, { parseYaml: (t) => (t === "\0layered" ? config : parseYaml(t)), filters, lenient: true, gaps, renderMarkdown, time });
  // A stylesheet with front matter is a template to Jekyll (css/history.css reads `years:`); jekyll-enough copies it.
  for (const [k, v] of Object.entries(eng.files)) {
    const fm = /^---\r?\n(?:[\s\S]*?\r?\n)?---\r?\n?/.exec(v);
    if (k.endsWith(".css") && fm) site["_site/" + k] = renderLiquid(v.slice(fm[0].length), { site: { ...config, time } }, { filters, lenient: true });
  }
  for (const [k, v] of Object.entries(binary)) site["_site/" + k] = v;
  return { site, gaps: [...new Set(gaps)], ms: Math.round(performance.now() - t0) };
}

const TYPES = { html: "text/html", css: "text/css", js: "text/javascript", json: "application/json", xml: "application/xml", xsl: "application/xml", svg: "image/svg+xml", txt: "text/plain", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
export async function stage(site, commit) {
  await caches.delete(STAGE);
  const c = await caches.open(STAGE);
  await Promise.all(Object.entries(site).map(([k, v]) => {
    const path = "/" + k.replace(/^_site\//, "");
    const ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1]?.toLowerCase();
    return c.put(new Request(path), new Response(v, { headers: { "content-type": (TYPES[ext] || "application/octet-stream") + (/^(html|css|js|xml|xsl|txt|json)$/.test(ext) ? "; charset=utf-8" : ""), "x-staged-commit": commit || "" } }));
  }));
  return Object.keys(site).length;
}
