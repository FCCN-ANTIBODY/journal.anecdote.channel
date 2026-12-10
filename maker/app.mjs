// app.mjs — the maker: pieces, the writing surface, save-as-commit, the staged preview, history, send.
//
// It starts from the site itself: sources.json (written by bin/maker-sources.mjs when the site was built) says
// which journals the site mounts, what their repositories held at that build, and where those repositories
// are; site.json is the site's own settings. Nothing about a particular site is written in this file.
import { openStore } from "./store.mjs";
import { createEditor } from "./editor.mjs";
import { split, join, read, setKey, formValues, FIELDS, starter, slugOf } from "./frontmatter.mjs";
import { build, stage, filesOf } from "./site.mjs";
import { parseCommit } from "./vendor/git-enough/read.mjs";
import { publish, Conflict } from "./publish.mjs";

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

const store = await openStore("journal");
const repo = store.repo;
let settings = (await store.meta.get("settings")) || null;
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
  if (view === "send") listSend();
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
  return `${settings.author} <> ${t} ${tz}`;
}
async function commit(message) {
  const index = [];
  for (const [path, v] of working) index.push({ path, oid: await repo.addBlob(typeof v === "string" ? enc.encode(v) : v), mode: "100644" });
  for (const g of gitlinks) index.push({ path: g.path, oid: g.oid, mode: "160000" });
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
  const res = await build(files, { mount: settings.path, siteConfig });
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

// ---- history -----------------------------------------------------------------------------------------
function listHistory() {
  const ul = $("history"); ul.innerHTML = "";
  let oid = repo.resolveHead(), n = 0;
  while (oid && n++ < 200) {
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
async function take(j, message) {
  working = new Map(Object.entries(j.files));
  gitlinks = j.gitlinks.map(({ path, oid }) => ({ path, oid }));
  const oid = await commit(message);
  const up = (await store.meta.get("upstream")) || { known: [] };
  await store.meta.set("upstream", { base: j.head, commit: oid, known: [...new Set([...(up.known || []), j.head])].slice(-50) });
  return oid;
}
async function startList() {
  const src = await getJSON("./sources.json");
  const box = $("start-journals"); box.innerHTML = "";
  const list = (src && src.journals) || [];
  $("start-none").hidden = list.length > 0;
  for (const j of list) {
    const b = document.createElement("button"); b.className = "mk-primary";
    b.textContent = `Open ${j.name}`;
    const note = document.createElement("p"); note.className = "mk-muted";
    note.textContent = `${Object.keys(j.files).filter((p) => /\/index\.md$/.test(p)).length} pieces from ${j.repo || "this site"} at ${j.head.slice(0, 7)}` + (j.gitlinks.length ? `, ${j.gitlinks.length} in their own repositories` : "");
    b.onclick = async () => {
      b.disabled = true; b.textContent = "opening…";
      await begin({ name: j.name, path: j.path, repo: j.repo, branch: j.branch, prefix: j.prefix, author: authorOf(j.files) || "A Writer", title: siteConfig.title || j.name });
      await take(j, `${j.repo || j.path} at ${j.head.slice(0, 7)}, as the site was built`);
      await rebuild(repo.resolveHead());
      status(); show("pieces");
    };
    box.append(b, note);
  }
}

// ---- send: saved changes to the journal's own repository ----------------------------------------------
async function unsent() {
  const up = await store.meta.get("upstream");
  if (!up) return { up, changes: new Map() };
  const was = filesOf(repo, up.commit).files, now = filesOf(repo, repo.resolveHead()).files;
  const changes = new Map();
  for (const [p, v] of now) if (!was.has(p) || !same(was.get(p), v)) changes.set(p, TEXT.test(p) ? dec.decode(v) : v);
  for (const p of was.keys()) if (!now.has(p)) changes.set(p, null);
  return { up, changes };
}
async function listSend() {
  $("send-repo").textContent = `${settings.repo || "?"} (${settings.branch})`;
  const { up, changes } = await unsent();
  $("send-base").textContent = up ? `This device took it at ${up.base.slice(0, 7)}.` + (changed().length ? " Unsaved edits are saved first." : "") : "";
  const ul = $("send-changes"); ul.innerHTML = "";
  for (const [p, v] of changes) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="k"></span><span class="p"></span>`;
    li.querySelector(".k").textContent = v === null ? "removed" : "changed";
    li.querySelector(".p").textContent = p;
    ul.appendChild(li);
  }
  if (!changes.size && !changed().length) ul.innerHTML = `<li class="mk-muted">Nothing to send: everything saved here is already there.</li>`;
  if (!$("send-message").value) $("send-message").value = messageFor([...changes.keys()].concat(changed()).filter((p, i, a) => a.indexOf(p) === i)) || "";
  const kept = await store.meta.get("token");
  if (kept && !$("send-token").value) { $("send-token").value = kept; $("send-remember").checked = true; }
}
$("send").onclick = async () => {
  const out = $("send-result"); out.className = ""; out.textContent = "";
  const token = $("send-token").value.trim();
  if (!token) { out.className = "bad"; out.textContent = "A token is needed to write to GitHub."; return; }
  if (!settings.repo) { out.className = "bad"; out.textContent = "This journal has no repository to send to."; return; }
  $("send").disabled = true;
  try {
    if (changed().length) await save();
    const { up, changes } = await unsent();
    if (!changes.size) { out.textContent = "Nothing to send."; return; }
    out.textContent = `sending ${changes.size} file(s)…`;
    const res = await publish({ repo: settings.repo, branch: settings.branch, prefix: settings.prefix, token, base: up.base, changes, message: $("send-message").value.trim() || messageFor([...changes.keys()]) });
    await store.meta.set("upstream", { base: res.sha, commit: repo.resolveHead(), known: [...new Set([...(up.known || []), up.base, res.sha])].slice(-50) });
    if ($("send-remember").checked) await store.meta.set("token", token); else await store.meta.del("token");
    $("send-message").value = "";
    out.className = "ok";
    out.innerHTML = `Sent as <a target="_blank" rel="noopener"></a>. The site shows it after its next build${siteConfig.repo_url ? ` (<a target="_blank" rel="noopener" href="${siteConfig.repo_url}/actions">run it now</a>)` : ""}.`;
    out.querySelector("a").href = res.url; out.querySelector("a").textContent = res.sha.slice(0, 7);
    listSend();
  } catch (e) {
    out.className = "bad";
    out.textContent = e instanceof Conflict ? e.message + ". Nothing was sent; take the site's newer copy once it has rebuilt, then redo those edits." : "Not sent: " + e.message;
  } finally { $("send").disabled = false; }
};
$("refresh").onclick = async () => {
  const out = $("refresh-result"); out.className = "mk-muted";
  const src = await getJSON("./sources.json");
  const j = src && src.journals.find((x) => x.path === settings.path);
  const up = await store.meta.get("upstream");
  if (!j) { out.textContent = "The site did not answer (or no longer has this journal)."; return; }
  if ((up.known || []).includes(j.head)) { out.textContent = `The site was built from ${j.head.slice(0, 7)}, which this device already has. Nothing newer yet.`; return; }
  if (changed().length || (await unsent()).changes.size) { out.className = "bad"; out.textContent = "Send (or undo) what is here first: taking the site's copy would put it over your edits."; return; }
  await take(j, `${j.repo || j.path} at ${j.head.slice(0, 7)}, as the site was built`);
  await rebuild(repo.resolveHead());
  out.className = "ok"; out.textContent = `Took ${j.head.slice(0, 7)}.`; status();
};

// ---- boot --------------------------------------------------------------------------------------------
if (!settings) { show("start"); startList(); }
else {
  $("journal-name").textContent = settings.title;
  status();
  show("pieces");
  const staged = await store.meta.get("staged");
  if (repo.resolveHead() && staged !== repo.resolveHead()) rebuild(repo.resolveHead());
  else previewAt = staged;
}
window.maker = { store, editor, working: () => working, rebuild, save };   // for the lab's own probes
