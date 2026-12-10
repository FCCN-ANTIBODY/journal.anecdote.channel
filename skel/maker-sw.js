// maker-sw.js — the journal maker's service worker. Registered only by /maker/, so a reader who never
// opens the maker never has it. It sits at the site root because a worker can only see paths under its own,
// and the preview has to be the journal at its real URLs (/journal/<name>/<Piece>/, /css/…).
//
// It does two things and leaves everything else alone:
//   /maker/…      the maker itself (and the site's /css/, /fonts/ it loads), network first, kept so the
//                 maker opens with no connection.
//   the preview   a frame the maker opens (?maker in its first URL) is answered from Cache Storage
//                 "maker-staged": the journal as last built ON THIS DEVICE. Every request that frame makes
//                 is answered the same way, falling back to the network for what a build does not make
//                 (fonts, images, exhibits). A top-level page is never touched: the live site stays live.
const SHELL = "maker-shell-v1";
const STAGE = "maker-staged";
const previews = new Set();          // client ids of documents served from the stage
const makers = new Set();            // client ids of the maker's own pages: their /css/, /fonts/ are kept too

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/maker/")) {
    if (req.mode === "navigate" && e.resultingClientId) makers.add(e.resultingClientId);
    return e.respondWith(shell(req));
  }
  if (makers.has(e.clientId)) return e.respondWith(shell(req));   // the engine's css and fonts the maker uses
  if (req.mode === "navigate") {
    const framed = req.destination === "iframe";
    if (url.searchParams.has("maker") || (framed && fromPreview(req))) {
      return e.respondWith(staged(url, true).then((res) => { if (e.resultingClientId) previews.add(e.resultingClientId); return res; }));
    }
    return;                          // the live site
  }
  if (previews.has(e.clientId)) return e.respondWith(staged(url, false));
});

// A worker can be stopped and started at any time, which forgets the sets above; the maker says hello on load.
// It also hands over what it loaded before this worker was in control, so the first visit is enough to
// open the maker again with no connection.
self.addEventListener("message", (e) => {
  if (!e.data || !e.source) return;
  if (e.data === "maker" || e.data.maker) makers.add(e.source.id);
  const keep = (e.data.keep || []).filter((u) => { try { return new URL(u).origin === location.origin; } catch { return false; } });
  if (!keep.length) return;
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(keep.map(async (u) => {
    if (await c.match(u)) return;
    try { const r = await fetch(u); if (r.ok) await c.put(u, r); } catch {}
  }))));
});

// A link followed inside the preview stays in the preview: its referrer is a staged page.
function fromPreview(req) {
  try { const r = new URL(req.referrer); return r.origin === location.origin && !r.pathname.startsWith("/maker/") && previews.size > 0; } catch { return false; }
}

async function shell(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch {
    return (await c.match(req, { ignoreSearch: true })) || new Response("offline, and this file was never kept", { status: 504 });
  }
}

async function staged(url, page) {
  const c = await caches.open(STAGE);
  const p = decodeURIComponent(url.pathname);
  for (const key of p.endsWith("/") ? [p + "index.html"] : [p, p + "/index.html"]) {
    const hit = await c.match(new Request(key));
    if (hit) return hit;
  }
  try { return await fetch(url.pathname + url.search); }       // not built by the maker: the live site's copy
  catch {
    const nf = page && (await c.match(new Request("/404.html")));
    return new Response(nf ? await nf.text() : "Not staged on this device, and there is no connection.", { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
