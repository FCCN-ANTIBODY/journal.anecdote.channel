// the node-side seams the pile tools share.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function parseArgs(argv, { flags = [], multi = [] } = {}) {
  const opt = { _: [] };
  for (const m of multi) opt[m] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { opt._.push(a); continue; }
    const k = a.slice(2);
    if (flags.includes(k)) opt[k] = true;
    else if (multi.includes(k)) opt[k].push(argv[++i]);
    else opt[k] = argv[++i];
  }
  return opt;
}

export async function pileEngine(dir, site = ".") {
  const root = resolve(dir || process.env.PILE_ENGINE || join(site, ".pile-engine"));
  const feedOpen = join(root, "bin/feed-open.mjs"), dropPack = join(root, "bin/drop-pack");
  if (!existsSync(feedOpen) || !existsSync(dropPack))
    throw new Error(`no data-pile at ${root} (mount it at .pile-engine/, or pass --pile-engine / set PILE_ENGINE)`);
  const lib = await import(pathToFileURL(feedOpen));
  if (typeof lib.openDisclosed !== "function")
    throw new Error(`data-pile at ${root} predates openDisclosed and pad/v1; these tools need it`);
  return { root, dropPack, ...lib };
}

// keys/drop.signers is an ssh allowed_signers file (principal "drop").
export function sshVerifier(signersText) {
  const line = signersText.trim().split("\n").find((l) => l && !l.startsWith("#"));
  if (!line) throw new Error("keys/drop.signers names no signer");
  const [principal, ...key] = line.split(/\s+/);
  const fingerprint = execFileSync("ssh-keygen", ["-lf", "-"], { input: key.join(" ") + "\n" }).toString().split(" ")[1];
  const dir = mkdtempSync(join(tmpdir(), "pile-verify-"));
  const allowed = join(dir, "allowed_signers");
  writeFileSync(allowed, line + "\n");
  let n = 0;
  const verifySignature = async ({ message, armored, namespace }) => {
    const sig = join(dir, `sig${n++}`);
    writeFileSync(sig, armored);
    const r = spawnSync("ssh-keygen", ["-Y", "verify", "-f", allowed, "-I", principal, "-n", namespace, "-s", sig], { input: message });
    rmSync(sig, { force: true });
    return r.status === 0 ? { ok: true, by: fingerprint } : { ok: false, reason: (r.stderr || "").toString().trim() || "ssh-keygen refused" };
  };
  return { fingerprint, verifySignature, close: () => rmSync(dir, { recursive: true, force: true }) };
}

// ---- origins: (ref, path) -> bytes or null -----------------------------------------------------------------
export function openOrigin(origin, { repo, mainRef = "main" } = {}) {
  if (origin.startsWith("dir:")) {
    const root = resolve(origin.slice(4));
    return {
      get: async (ref, path) => {
        if (ref !== mainRef) throw new Error(`dir: origin reads only ${mainRef}; ${ref} needs a git: or https: origin`);
        const p = join(root, path);
        return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
      },
      close() {},
    };
  }
  if (origin.startsWith("git:")) {
    const p = spawn("git", ["--git-dir", resolve(origin.slice(4)), "cat-file", "--batch"], { stdio: ["pipe", "pipe", "ignore"] });
    let buf = Buffer.alloc(0);
    const queue = [];
    p.stdout.on("data", (d) => { buf = Buffer.concat([buf, d]); drain(); });
    function drain() {
      while (queue.length) {
        const nl = buf.indexOf(10);
        if (nl < 0) return;
        const head = buf.subarray(0, nl).toString();
        if (/ missing$| ambiguous$/.test(head)) { buf = buf.subarray(nl + 1); queue.shift()(null); continue; }
        const size = +head.split(" ")[2];
        if (buf.length < nl + 1 + size + 1) return;
        const body = new Uint8Array(buf.subarray(nl + 1, nl + 1 + size));
        buf = buf.subarray(nl + 1 + size + 1);
        queue.shift()(body);
      }
    }
    return {
      get: (ref, path) => new Promise((ok) => { queue.push(ok); p.stdin.write(`${ref}:${path}\n`); }),
      close: () => p.stdin.end(),
    };
  }
  if (!/^https?:\/\//.test(origin)) throw new Error(`unknown origin ${origin} (dir:PATH, git:GITDIR or an https:// raw origin)`);
  if (!repo) throw new Error("an https origin needs --repo owner/name");
  const seg = (s) => s.split("/").map(encodeURIComponent).join("/");
  return {
    get: async (ref, path) => {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(`${origin.replace(/\/$/, "")}/${repo}/refs/heads/${seg(ref)}/${seg(path)}`);
        if (r.status === 404) return null;
        if (r.ok) return new Uint8Array(await r.arrayBuffer());
        if (attempt >= 3) throw new Error(`${r.status} for ${ref}:${path}`);
        await new Promise((ok) => setTimeout(ok, 250 * 2 ** attempt));
      }
    },
    close() {},
  };
}

// A fixed-size pool, because the naive builder (every resource, nothing prepared) still has to be a polite one.
export function pool(get, concurrency = 16) {
  const stats = { requests: 0, bytes: 0, byKind: {} };
  let active = 0; const waiting = [];
  const fetchOne = async (kind, ref, path) => {
    if (active >= concurrency) await new Promise((ok) => waiting.push(ok));
    active++;
    try {
      const b = await get(ref, path);
      const n = b ? b.length : 0, k = (stats.byKind[kind] ??= { requests: 0, bytes: 0 });
      stats.requests++; stats.bytes += n; k.requests++; k.bytes += n;
      return b;
    } finally { active--; waiting.shift()?.(); }
  };
  return { fetchOne, stats };
}

export const sha256hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
export const ageOpen = (identityFile, file) => execFileSync("age", ["-d", "-i", identityFile, file], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
