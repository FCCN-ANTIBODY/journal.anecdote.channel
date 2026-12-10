// clone.mjs — the journal's repository, taken onto this device once, and carried off it as a git bundle.
//
// Taking it is git-enough's Castle without the network protocol: the site's build packed the repository's
// history next to sources.json (bin/maker-sources.mjs), so the device reads one same-origin file, resolves its
// deltas, checks every object id, and holds the journal's whole lineage from then on. Nothing is ever pulled
// into it again: the device is the journal's origin, and it needs no account and no token.
//
// Carrying it off is a git bundle: the commits made here, as one file any git can fetch from
// (`git fetch writer.bundle main`). The bundle names the commit the device started from as its prerequisite,
// so it carries only what is new: the receiving repository already holds the rest, including the binary
// files the clone left out.
import { readPack } from "./vendor/git-enough/unpack.mjs";
import { packObjects } from "./vendor/git-enough/pack.mjs";
import { parseCommit, parseTree } from "./vendor/git-enough/read.mjs";

const enc = new TextEncoder();

// Fetch the pack at `url`, import it into `repo`, and point `ref` at `head`. Every object is verified by
// readPack (its id is recomputed from its bytes), and `head` must be among them.
export async function cloneInto(repo, url, head, { ref = "refs/heads/main" } = {}) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`the site has no clone of this journal (${res.status})`);
  const { objects } = await readPack(new Uint8Array(await res.arrayBuffer()));
  const c = objects.get(head);
  if (!c || c.type !== "commit") throw new Error("the clone does not hold the commit the site was built from");
  for (const [id, o] of objects) repo.objects.set(id, o);
  repo.updateRef(ref, head);
  repo.setHead(ref);
  return objects.size;
}

// Every object id reachable from `commit`'s tree, present on this device or not (a binary the clone left out
// is still named by its tree).
function treeIds(objects, treeOid, into) {
  if (into.has(treeOid)) return into;
  into.add(treeOid);
  const t = objects.get(treeOid);
  if (!t) return into;
  for (const e of parseTree(t.content)) {
    if (e.mode === "40000") treeIds(objects, e.oid, into);
    else if (e.mode !== "160000") into.add(e.oid);
  }
  return into;
}

// The commits from `head` back to (not including) `base`, newest first. Stops at a commit this device does
// not hold. Follows first parents: the device only ever makes a straight line on top of its clone.
export function commitsSince(objects, head, base) {
  const out = [];
  for (let oid = head; oid && oid !== base; ) {
    const o = objects.get(oid);
    if (!o) break;
    out.push(oid);
    oid = parseCommit(o.content).parents[0];
  }
  return out;
}

// A v2 git bundle of everything made on this device since `base`: `base` as the prerequisite, `head` on `ref`.
export async function bundleSince(repo, { head, base, ref = "refs/heads/main" }) {
  const objects = repo.objects;
  const fresh = commitsSince(objects, head, base);
  if (!fresh.length) return null;
  const known = base && objects.get(base) ? treeIds(objects, parseCommit(objects.get(base).content).tree, new Set()) : new Set();
  const want = new Set(fresh);
  for (const c of fresh) for (const id of treeIds(objects, parseCommit(objects.get(c).content).tree, new Set())) if (!known.has(id)) want.add(id);
  const missing = [...want].filter((id) => !objects.has(id));
  if (missing.length) throw new Error(`${missing.length} object(s) made here are missing from this device`);
  const pack = await packObjects([...want].map((id) => objects.get(id)));
  const header = "# v2 git bundle\n" + (base ? `-${base} the commit this device started from\n` : "") + `${head} ${ref}\n\n`;
  const out = new Uint8Array(enc.encode(header).length + pack.length);
  out.set(enc.encode(header), 0); out.set(pack, out.length - pack.length);
  return { bytes: out, commits: fresh.length, objects: want.size };
}
