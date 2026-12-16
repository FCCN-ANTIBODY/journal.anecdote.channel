// declaration.mjs: read a journal's journal.yml well enough for a launch ring (docs/ring.md).
//
// Not a YAML parser. journal.yml is written by the engine in a known, flat shape: top-level `key: value` lines and
// one level of indented keys under `face:`. Values are JSON-quoted strings or bare words. Anything else is ignored,
// so a site that shadows the file with richer YAML still yields the keys a ring needs.
export function readDeclaration(text) {
  const out = {}; let section = null;
  for (const line of String(text || "").split("\n")) {
    if (/^\s*(#|$)/.test(line) || line.startsWith("---")) continue;
    const m = /^(\s*)([A-Za-z_][\w-]*):\s*(.*?)\s*$/.exec(line); if (!m) continue;
    const [, indent, key, raw] = m;
    const value = raw === "" ? null : unquote(raw);
    if (!indent) { section = value === null ? (out[key] = {}) : null; if (value !== null) out[key] = value; }
    else if (section) section[key] = value;
  }
  return out;
}
function unquote(raw) {
  const v = raw.replace(/\s+#.*$/, "");
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

// Where a ring looks for it, in order: the .well-known mirror, then the file itself.
export async function fetchDeclaration(engine, fetchImpl = fetch) {
  for (const path of ["/.well-known/journal.yml", "/journal.yml"]) {
    try { const r = await fetchImpl(new URL(path, engine).href, { cache: "no-cache" }); if (r.ok) return { at: path, ...readDeclaration(await r.text()) }; } catch {}
  }
  return null;
}
