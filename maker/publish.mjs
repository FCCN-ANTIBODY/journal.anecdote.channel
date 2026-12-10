// publish.mjs — send saved changes to the journal's own repository, from the phone, as one commit.
//
// git's own wire protocol cannot be spoken from a page (GitHub sends it no CORS headers), but GitHub's REST
// git-data API can: blobs, a tree over the current one, a commit, and a fast-forward of the branch. Only the
// files that changed are sent; everything else (exhibits, ejected pieces' pins) is carried by the base tree.
//
// The token is the writer's own fine-grained token with Contents: write on that one repository. It is sent
// to api.github.com and nowhere else.
const API = "https://api.github.com";

export class Conflict extends Error {}

export async function publish({ repo, branch = "main", prefix = "", token, base, changes, message }) {
  const call = async (method, path, body) => {
    const res = await fetch(`${API}/repos/${repo}${path}`, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(data && data.message) || res.statusText}`);
    return data;
  };
  const ref = await call("GET", `/git/ref/heads/${encodeURIComponent(branch)}`);
  const head = ref.object.sha;
  const paths = [...changes.keys()].map((p) => prefix + p);
  if (base && head !== base) {
    // The branch moved since this device started from it. Go ahead only if none of the same files moved.
    const cmp = await call("GET", `/compare/${base}...${head}`);
    const theirs = new Set((cmp.files || []).map((f) => f.filename));
    const both = paths.filter((p) => theirs.has(p));
    if (both.length) throw new Conflict(`Changed on GitHub since this device last took the journal: ${both.join(", ")}`);
  }
  const commit = await call("GET", `/git/commits/${head}`);
  const tree = [];
  for (const [path, content] of changes) {
    if (content === null) tree.push({ path: prefix + path, mode: "100644", type: "blob", sha: null });
    else if (typeof content === "string") tree.push({ path: prefix + path, mode: "100644", type: "blob", content });
    else {
      let s = ""; for (const b of content) s += String.fromCharCode(b);
      const blob = await call("POST", "/git/blobs", { content: btoa(s), encoding: "base64" });
      tree.push({ path: prefix + path, mode: "100644", type: "blob", sha: blob.sha });
    }
  }
  const t = await call("POST", "/git/trees", { base_tree: commit.tree.sha, tree });
  const c = await call("POST", "/git/commits", { message, tree: t.sha, parents: [head] });
  await call("PATCH", `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: c.sha, force: false });
  return { sha: c.sha, url: `https://github.com/${repo}/commit/${c.sha}`, movedFrom: head !== base ? head : null };
}
