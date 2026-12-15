// app.mjs — the maker: pieces, the writing surface, save-as-commit, the staged preview, history, and the
// origin this device has become.
//
// It starts from the site itself, once: sources.json (written by bin/maker-sources.mjs when the site was built)
// says which journals the site mounts and where each one's clone is; site.json is the site's own settings.
// After that the journal's repository lives in this browser and nothing is pulled into it again. There is no
// account and no token anywhere in the maker. Nothing about a particular site is written in this file.
import { openStore } from "./store.mjs";
import { createEditor } from "./editor.mjs";
import { split, join, read, setKey, formValues, FIELDS, starter, slugOf } from "./frontmatter.mjs";
import { build, stage, filesOf } from "./site.mjs";
import { parseCommit, walkTree } from "./vendor/git-enough/read.mjs";
import { cloneInto, bundleSince, commitsSince } from "./clone.mjs";
import { makeCopy } from "./copy.mjs";

const $ = (id) => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
const TEXT = /\.(md|markdown|html|yml|yaml|json|css|js|xml|xsl|txt|svg)$|(^|\/)\.gitmodules$/i;
const asText = (path, v) => (typeof v === "string" ? v : TEXT.test(path) ? dec.decode(v) : v);
const same = (a, b) => a === b || (a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((x, i) => x === b[i]));

document.documentElement.dataset.dark = String(matchMedia("(prefers-color-scheme: dark)").matches);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/maker-sw.js", { scope: "/" }).catch((e) => console.warn("no service worker:", e));
  // tell the worker this is the maker, and what the page loaded, so all of it opens again offline
  const keep = () => [location.href, ...performance.getEntriesByType("resource").map((e) => e.name)];
  navigator.serviceWorker.ready.then((r) => {
    r.active && r.active.postMessage({ maker: true, keep: keep() });
    setTimeout(() => r.active && r.active.postMessage({ maker: true, keep: keep() }), 4000);
  });
}
const getJSON = async (u) => { try { const r = await fetch(new URL(u, import.meta.url), { cache: "no-cache" }); return r.ok ? await r.json() : null; } catch { return null; } };
const siteConfig = (await getJSON("./site.json")) || {};
// The site's face, if it wears one: the maker writes in the journal's own look (_config.yml `face:`).
if (siteConfig.face) $("face").href = siteConfig.face;

const store = await openStore("journal");
const repo = store.repo;
let settings = (await store.meta.get("settings")) || null;
// The site's own pages, includes and data, so the preview is the whole site. Kept from the clone, and
// refreshed from the site whenever it answers: it is the site's layer, not the writer's.
let siteLayer = (await store.meta.get("layer")) || {};
getJSON("./sources.json").then((src) => { if (src && src.layer) { siteLayer = src.layer; store.meta.set("layer", siteLayer); } });
let committed = new Map(), gitlinks = [], working = new Map();
let current = null, yaml = "", previewAt = null;

function loadHead() {
  const got = filesOf(repo, repo.resolveHead());
  committed = new Map([...got.files].map(([p, v]) => [p, asText(p, v)]));
  gitlinks = got.gitlinks;
  working = new Map(committed);
}
loadHead();
const drafts = (await store.meta.get("working")) || {};
for (const [p, v] of Object.entries(drafts)) v === null ? working.delete(p) : working.set(p, v);

// ---- status ------------------------------------------------------------------------------------------
const changed = () => {
  const out = [];
  for (const [p, v] of working) if (!committed.has(p) || !same(committed.get(p), v)) out.push(p);
  for (const p of committed.keys()) if (!working.has(p)) out.push(p);
  return out;
};
function status(note) {
  const c = changed(), head = repo.resolveHead();
  const el = $("status");
  el.classList.toggle("dirty", c.length > 0);
  el.textContent = note || (c.length ? `${c.length} unsaved` : head ? `saved · ${head.slice(0, 7)}` : "nothing saved yet");
  $("save").disabled = c.length === 0;
}
let draftTimer = 0;
function keepDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const d = {};
    for (const p of changed()) d[p] = working.has(p) ? working.get(p) : null;
    store.meta.set("working", d);
  }, 400);
  status();
}

// ---- views -------------------------------------------------------------------------------------------
function show(view) {
  for (const s of document.querySelectorAll(".mk-view")) s.hidden = s.id !== "v-" + view;
  for (const b of $("tabs").children) b.setAttribute("aria-current", String(b.dataset.view === view));
  $("tabs").hidden = view === "start";
  if (view === "pieces") listPieces();
  if (view === "history") listHistory();
  if (view === "preview") refreshPreview();
  if (view === "keep") listKeep();
  if (view === "write" && !current) return show("pieces");
  scrollTo(0, 0);
}
$("tabs").addEventListener("click", (e) => { const v = e.target.dataset && e.target.dataset.view; if (v) show(v); });

// ---- pieces ------------------------------------------------------------------------------------------
function pieces() {
  const out = [];
  for (const [p, v] of working) {
    const m = /^([^/]+)\/index\.md$/.exec(p); if (!m || typeof v !== "string") continue;
    const d = read(split(v).yaml);
    out.push({ dir: m[1], title: d.title || m[1], date: d.date ? String(d.date).slice(0, 10) : "", published: d.published !== false && d.published !== "false", dirty: !committed.has(p) || committed.get(p) !== v, isNew: !committed.has(p) });
  }
  out.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.title.localeCompare(b.title));
  return out;
}
function submoduleUrls() {
  const urls = {}; let cur = null;
  for (const line of String(working.get(".gitmodules") || "").split("\n")) {
    const p = /^\s*path\s*=\s*(.+)$/.exec(line); if (p) cur = p[1].trim();
    const u = /^\s*url\s*=\s*(.+)$/.exec(line); if (u && cur) urls[cur] = u[1].trim();
  }
  return urls;
}
function listPieces() {
  const ul = $("pieces"); ul.innerHTML = "";
  for (const p of pieces()) {
    const li = document.createElement("li");
    if (p.dir === current) li.className = "current";
    li.innerHTML = `<div class="t"></div><div class="m"><span class="d"></span></div>`;
    li.querySelector(".t").textContent = p.title;
    li.querySelector(".d").textContent = p.date || "no date";
    const m = li.querySelector(".m");
    if (!p.published) m.insertAdjacentHTML("beforeend", `<span class="pill draft">not published</span>`);
    if (p.dirty) m.insertAdjacentHTML("beforeend", `<span class="pill dirty">${p.isNew ? "new" : "unsaved"}</span>`);
    li.onclick = () => openPiece(p.dir);
    ul.appendChild(li);
  }
  const urls = submoduleUrls();
  for (const g of gitlinks) {
    const li = document.createElement("li"); li.className = "ejected";
    li.innerHTML = `<div class="t"></div><div class="m"><span class="pill">its own repository</span><span class="u"></span></div>`;
    li.querySelector(".t").textContent = g.path.replace(/-/g, " ");
    li.querySelector(".u").textContent = (urls[g.path] || "").replace(/^https:\/\/github\.com\//, "") + " @ " + g.oid.slice(0, 7);
    li.title = "Ejected: this piece's single point of truth is its own repository. The journal pins it at " + g.oid.slice(0, 7) + ".";
    ul.appendChild(li);
  }
}
$("new-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("new-title").value.trim(); if (!title) return;
  let dir = slugOf(title), n = 2;
  while (working.has(dir + "/index.md") || gitlinks.some((g) => g.path === dir)) dir = slugOf(title) + "-" + n++;
  working.set(dir + "/index.md", starter({ title, author: settings.author, date: new Date().toISOString().slice(0, 10) }));
  $("new-title").value = "";
  keepDraft();
  openPiece(dir);
});

// ---- writing -----------------------------------------------------------------------------------------
const editor = createEditor($("editor"), { onChange: (body) => { if (!current) return; working.set(current + "/index.md", join(yaml, body)); keepDraft(); } });
function setYaml(next) { yaml = next; working.set(current + "/index.md", join(yaml, editor.get())); keepDraft(); summarize(); }
function summarize() {
  const v = formValues(yaml);
  $("details-sum").textContent = [v.date, v.tags.length ? v.tags.join(", ") : "", v.published ? "published" : "not published"].filter(Boolean).join(" · ");
}
function openPiece(dir) {
  current = dir;
  const src = working.get(dir + "/index.md");
  ({ yaml } = split(src));
  editor.set(split(src).body);
  const v = formValues(yaml);
  $("piece-title").textContent = v.title || "";
  const box = $("fields"); box.innerHTML = "";
  for (const f of FIELDS) {
    if (f.key === "title") continue;
    const row = document.createElement("label"); row.className = "f";
    const input = document.createElement("input");
    input.type = f.kind === "bool" ? "checkbox" : f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text";
    if (f.kind === "bool") input.checked = v[f.key]; else input.value = f.kind === "tags" ? v[f.key].join(", ") : v[f.key];
    if (f.hint) input.placeholder = f.hint;
    input.addEventListener(f.kind === "bool" ? "change" : "input", () => {
      const val = f.kind === "bool" ? input.checked : f.kind === "tags" ? input.value.split(",").map((s) => s.trim()).filter(Boolean) : input.value;
      setYaml(setKey(yaml, f.key, val));
    });
    row.append(f.label, input); box.appendChild(row);
  }
  summarize();
  show("write");
}
$("piece-title").addEventListener("input", () => setYaml(setKey(yaml, "title", $("piece-title").textContent.replace(/\n/g, " ").trim())));
$("piece-title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("editor").focus(); } });

// ---- save = commit; then build and stage ---------------------------------------------------------------
function ident() {
  const t = Math.floor(Date.now() / 1000), o = -new Date().getTimezoneOffset();
  const tz = (o >= 0 ? "+" : "-") + String(Math.floor(Math.abs(o) / 60)).padStart(2, "0") + String(Math.abs(o) % 60).padStart(2, "0");
  return { name: settings.author, email: "", epoch: t, tz };   // git-enough's ident; no address is ever invented
}
// A commit is the previous tree with the writer's changes laid over it. Entries the maker does not edit
// (binaries the clone left out, ejected pieces' gitlinks, file modes) pass through untouched.
async function commit(message) {
  const parentOid = repo.resolveHead();
  const entries = new Map();
  if (parentOid) for (const e of walkTree(repo.objects, parseCommit(repo.objects.get(parentOid).content).tree)) entries.set(e.path, { path: e.path, oid: e.oid, mode: e.mode });
  for (const g of gitlinks) entries.set(g.path, { path: g.path, oid: g.oid, mode: "160000" });
  for (const p of committed.keys()) if (!working.has(p)) entries.delete(p);
  for (const [path, v] of working) {
    if (parentOid && committed.has(path) && same(committed.get(path), v)) continue;
    entries.set(path, { path, oid: await repo.addBlob(typeof v === "string" ? enc.encode(v) : v), mode: (entries.get(path) || {}).mode || "100644" });
  }
  const index = [...entries.values()];
  const tree = await repo.writeTree(index);
  const parent = repo.resolveHead();
  const me = ident();
  const oid = await repo.commitTree({ tree, parents: parent ? [parent] : [], author: me, committer: me, message: message.trim() + "\n" });
  repo.updateRef(repo.head(), oid);
  await store.flush();
  await store.meta.set("working", {});
  loadHead();
  return oid;
}
function messageFor(paths) {
  if (!paths.length) return "";
  const names = paths.map((p) => { const v = working.get(p); return typeof v === "string" && /index\.md$/.test(p) ? (read(split(v).yaml).title || p) : p; });
  return names.length === 1 ? names[0] : `${names.length} pieces: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ", …" : ""}`;
}
async function save() {
  const c = changed(); if (!c.length) return;
  $("save").disabled = true;
  status("saving…");
  const oid = await commit(messageFor(c));
  await rebuild(oid);
  status();
}
$("save").onclick = save;
addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } });

let lastBuild = null;
async function rebuild(oid) {
  const { files } = filesOf(repo, oid);
  const res = await build(files, { mount: settings.path, siteConfig, layer: siteLayer });
  await stage(res.site, oid);
  previewAt = oid; lastBuild = res;
  await store.meta.set("staged", oid);
  if (!$("v-preview").hidden) refreshPreview(true);
  return res;
}
function refreshPreview(reload = false) {
  const path = current && working.has(current + "/index.md") ? `/${settings.path}/${current}/` : "/";
  const latest = previewAt === repo.resolveHead();
  $("preview-what").textContent = previewAt ? `${latest ? "latest save" : "an older save"} · ${previewAt.slice(0, 7)}` + (lastBuild ? ` · built in ${lastBuild.ms} ms` : "") : "nothing saved yet";
  $("preview-open").href = path;
  const f = $("preview");
  if (reload || new URL(f.src || "about:blank", location.href).pathname !== path) f.src = path + "?maker=" + (previewAt || "").slice(0, 7);
}

// ---- a public copy: the piece as of its last save, rendered here into one inert file ---------------------
$("copy-piece").onclick = async () => {
  const out = $("copy-result"); out.className = "mk-muted";
  try {
    const head = repo.resolveHead();
    const { files } = filesOf(repo, head);
    const { text, gaps } = await makeCopy(new Map([...files].map(([p, v]) => [p, asText(p, v)])), current, { journal: settings.name, source: head, mount: settings.path, siteConfig, layer: siteLayer });
    const name = `${settings.name}--${current}.md`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    out.className = "ok";
    out.textContent = `${name}, of ${head.slice(0, 7)}` + (changed().includes(current + "/index.md") ? " (unsaved edits are not in it)" : "") + (gaps.length ? `; missing while rendering: ${gaps.join(", ")}` : "");
  } catch (e) { out.className = "bad"; out.textContent = "No copy: " + e.message; }
};

// ---- history -----------------------------------------------------------------------------------------
function listHistory() {
  const ul = $("history"); ul.innerHTML = "";
  let oid = repo.resolveHead(), n = 0;
  while (oid && repo.objects.has(oid) && n++ < 200) {
    const c = parseCommit(repo.objects.get(oid).content);
    const li = document.createElement("li");
    const when = new Date(Number((/ (\d+) [+-]\d{4}$/.exec(c.author) || [])[1]) * 1000);
    li.innerHTML = `<div class="t"></div><div class="m"><span class="o"></span><span class="w"></span></div>`;
    li.querySelector(".t").textContent = c.message.trim() || "(no message)";
    li.querySelector(".o").textContent = oid.slice(0, 7) + (oid === previewAt ? " · in preview" : "");
    li.querySelector(".w").textContent = isNaN(when) ? "" : when.toLocaleString();
    const at = oid;
    li.onclick = async () => { status("building " + at.slice(0, 7) + "…"); await rebuild(at); status(); show("preview"); };
    ul.appendChild(li);
    oid = c.parents[0];
  }
}

// ---- first run: take a journal from the site ----------------------------------------------------------
const mostCommon = (xs) => { const n = {}; let best = null; for (const x of xs) if (x && (n[x] = (n[x] || 0) + 1) > (n[best] || 0)) best = x; return best; };
function authorOf(files) {
  return mostCommon(Object.entries(files).filter(([p]) => /\/index\.md$/.test(p)).map(([, v]) => read(split(v).yaml).author).filter((a) => typeof a === "string"));
}
async function begin(s) { settings = s; await store.meta.set("settings", s); $("journal-name").textContent = s.title; }
// The one time anything comes in. A journal with its own repository is CLONED, its whole history; a journal
// kept inside the site's repository starts here as a fresh root commit of its text.
async function take(j, onStep = () => {}, layer = {}) {
  siteLayer = layer; await store.meta.set("layer", layer);
  if (j.pack) {
    onStep("cloning…");
    const n = await cloneInto(repo, new URL(j.pack, new URL("./sources.json", import.meta.url)).href, j.head);
    onStep(`keeping ${n} objects…`);
    await store.flush();
    await store.meta.set("origin", { cloned: j.head, from: j.repo, at: Date.now() });
    loadHead();
    return j.head;
  }
  working = new Map(Object.entries(j.files));
  gitlinks = j.gitlinks.map(({ path, oid }) => ({ path, oid }));
  const oid = await commit(`${j.path}, as the site was built from ${j.head.slice(0, 7)}`);
  await store.meta.set("origin", { cloned: null, from: j.repo, at: Date.now() });
  return oid;
}
// The other door: a journal of the writer's own, started here from nothing. Its repository is a journal's own
// (pieces at its root, mounted at journal/<folder> for the preview), with a README and the author's sitemap, the
// shape a cite- repository has. It has no remote and no canonical name: the writer gives it one, if ever, when
// they carry it somewhere others can clone it.
function ownFiles(name, author) {
  return new Map([
    ["README.md", `# ${name}\n\nA journal kept by ${author}. One folder per piece, \`index.md\` inside it, plain markdown:\nreadable here, on a phone, with no build and no site.\n`],
    ["sitemap.xml", `---\nlayout: sitemap-author\nauthor: ${JSON.stringify(author)}\n---\n`],
  ]);
}
$("own-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const author = $("own-author").value.trim(); if (!author) return;
  const name = slugOf($("own-name").value.trim() || author).toLowerCase();
  const out = $("own-result"); out.className = "mk-muted"; out.textContent = "starting…";
  $("own-start").disabled = true;
  try {
    persist();
    const dir = siteConfig.journal || "journal";
    await begin({ name, path: `${dir}/${name}`, repo: null, branch: "main", prefix: "", author, title: siteConfig.title || name, own: true });
    siteLayer = (await getJSON("./sources.json"))?.layer || siteLayer; await store.meta.set("layer", siteLayer);
    working = ownFiles(name, author); gitlinks = []; committed = new Map();
    const oid = await commit(`Start ${name}`);
    await store.meta.set("origin", { cloned: null, from: null, own: true, at: Date.now() });
    out.textContent = "building the preview…";
    await rebuild(oid);
    status(); show("pieces");
  } catch (err) {
    settings = null; await store.meta.del("settings");
    out.className = "bad"; out.textContent = "Could not start it: " + err.message;
    $("own-start").disabled = false;
  }
});
async function startList() {
  const src = await getJSON("./sources.json");
  const box = $("start-journals"); box.innerHTML = "";
  const list = (src && src.journals) || [];
  $("start-none").hidden = list.length > 0;
  $("start-journals").hidden = list.length === 0;
  for (const j of list) {
    const b = document.createElement("button"); b.className = "mk-primary";
    b.textContent = `Open ${j.name}`;
    const note = document.createElement("p"); note.className = "mk-muted";
    note.textContent = (j.pack ? `${j.repo} with all ${j.commits} commits of its history, at ${j.head.slice(0, 7)}` : `${Object.keys(j.files).filter((p) => /\/index\.md$/.test(p)).length} pieces from ${j.repo || "this site"} at ${j.head.slice(0, 7)}`)
      + (j.gitlinks.length ? `, ${j.gitlinks.length} pieces in their own repositories` : "");
    b.onclick = async () => {
      b.disabled = true;
      try {
        persist();
        await begin({ name: j.name, path: j.path, repo: j.repo, branch: j.branch, prefix: j.prefix, author: "A Writer", title: siteConfig.title || j.name });
        await take(j, (t) => (b.textContent = t), src.layer || {});
        settings.author = authorOf(Object.fromEntries([...committed].filter(([, v]) => typeof v === "string"))) || settings.author;
        await store.meta.set("settings", settings);
        b.textContent = "building the preview…";
        await rebuild(repo.resolveHead());
        status(); show("pieces");
      } catch (e) {
        settings = null; await store.meta.del("settings");
        b.disabled = false; b.textContent = `Open ${j.name}`; note.className = "bad"; note.textContent = "Could not open it: " + e.message;
      }
    };
    box.append(b, note);
  }
}

// ---- the origin: what this device holds, and a bundle to carry it off ----------------------------------
// Ask the browser to keep this site's storage through pressure: the journal's only copy may be here.
async function persist() { try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch { return false; } }
async function listKeep() {
  const origin = (await store.meta.get("origin")) || {};
  const head = repo.resolveHead();
  const made = head ? commitsSince(repo.objects, head, origin.cloned || null).length : 0;
  let total = 0; for (const o of repo.objects.values()) if (o.type === "commit") total++;
  const when = origin.at ? new Date(origin.at).toLocaleDateString() : "";
  $("keep-where").textContent = origin.cloned
    ? `Cloned from ${origin.from} at ${origin.cloned.slice(0, 7)}${when ? ", " + when : ""}. This browser holds ${total} commits of its history and is its origin now.`
    : origin.own
      ? `Your own journal, started on this device${when ? " on " + when : ""}. This browser holds all ${total} commits of it and is its only origin until you carry it somewhere.`
      : `Started here from the site's copy${when ? " on " + when : ""}. This browser holds all ${total} commits of it.`;
  $("keep-made").textContent = made ? `${made} commit${made === 1 ? "" : "s"} made on this device${changed().length ? ", and unsaved edits (save first to include them)" : ""}.` : "Nothing made on this device yet.";
  $("keep-bundle").disabled = !made;
  const kept = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  $("keep-storage").textContent = (kept ? "This browser has agreed to keep it." : "This browser has not promised to keep it: add the maker to your home screen and open it from there.")
    + (est && est.usage ? ` It takes ${(est.usage / 1048576).toFixed(1)} MB here.` : "");
}
$("keep-bundle").onclick = async () => {
  const out = $("keep-result"); out.className = "mk-muted"; out.textContent = "";
  try {
    const origin = (await store.meta.get("origin")) || {};
    const b = await bundleSince(repo, { head: repo.resolveHead(), base: origin.cloned || null, ref: repo.head() });
    if (!b) { out.textContent = "Nothing made here yet."; return; }
    const name = `${settings.name}-${repo.resolveHead().slice(0, 7)}.bundle`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([b.bytes], { type: "application/octet-stream" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    out.className = "ok";
    out.textContent = `${name}: ${b.commits} commit${b.commits === 1 ? "" : "s"}, ${b.objects} objects. Any git takes it with: git fetch ${name} ${repo.head().replace(/^refs\/heads\//, "")}`;
  } catch (e) { out.className = "bad"; out.textContent = "No bundle: " + e.message; }
};

// ---- boot --------------------------------------------------------------------------------------------
if (!settings || !repo.resolveHead()) { show("start"); startList(); }
else {
  $("journal-name").textContent = settings.title;
  status();
  show("pieces");
  const staged = await store.meta.get("staged");
  if (repo.resolveHead() && staged !== repo.resolveHead()) rebuild(repo.resolveHead());
  else previewAt = staged;
}
window.maker = { store, editor, working: () => working, rebuild, save };   // for the lab's own probes
