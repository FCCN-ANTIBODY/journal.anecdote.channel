// store.mjs — git-enough's in-memory repo, kept on this device in IndexedDB.
//
// The repo stays a Map in memory (that is what git-enough works on); this file only makes it survive a
// reload. Objects are content-addressed and write-once, so persisting is "put every oid we have not put
// yet"; refs are a handful of names. One database per journal namespace (later: per device account).
import { repo as makeRepo } from "./vendor/git-enough/repo.mjs";

const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); });

export async function openStore(name = "journal") {
  const open = indexedDB.open("maker:" + name, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore("objects");   // oid -> { type, content: Uint8Array }
    db.createObjectStore("refs");      // "refs/heads/main" -> oid, "HEAD" -> "refs/heads/main"
    db.createObjectStore("meta");      // settings, working-copy drafts
  };
  const db = await req(open);
  const r = makeRepo();
  const saved = new Set();

  { // load everything: a journal is small enough to hold, and git-enough expects to hold it
    const tx = db.transaction(["objects", "refs"], "readonly");
    const os = tx.objectStore("objects");
    const [keys, vals] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
    keys.forEach((k, i) => { r.objects.set(k, vals[i]); saved.add(k); });
    const rs = tx.objectStore("refs");
    const [rk, rv] = await Promise.all([req(rs.getAllKeys()), req(rs.getAll())]);
    rk.forEach((k, i) => (k === "HEAD" ? r.setHead(rv[i]) : r.updateRef(k, rv[i])));
  }

  async function flush() {
    const tx = db.transaction(["objects", "refs"], "readwrite");
    const os = tx.objectStore("objects");
    let n = 0;
    for (const [oid, o] of r.objects) if (!saved.has(oid)) { os.put({ type: o.type, content: o.content }, oid); saved.add(oid); n++; }
    const rs = tx.objectStore("refs");
    for (const [k, v] of r.refs) rs.put(v, k);
    rs.put(r.head(), "HEAD");
    await done(tx);
    return n;
  }
  const meta = {
    get: async (k) => req(db.transaction("meta").objectStore("meta").get(k)),
    set: async (k, v) => { const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(v, k); await done(tx); },
    del: async (k) => { const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").delete(k); await done(tx); },
  };
  async function wipe() { db.close(); await req(indexedDB.deleteDatabase("maker:" + name)); }
  return { repo: r, flush, meta, wipe, objectCount: () => r.objects.size };
}
