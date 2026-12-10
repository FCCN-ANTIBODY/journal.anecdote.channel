// frontmatter.mjs — the fields a writer sees, and the YAML they never have to.
//
// A piece is `---\n<yaml>\n---\n<markdown>`. The form edits a few known keys; every other line in the
// front matter (redirect_from lists, contact keys, anything a future engine reads) is kept byte-for-byte,
// in place. A key the form sets is rewritten on its own line, or appended if it was absent. Reading goes
// through jekyll-enough's yaml reader so the form sees exactly what the build will see.
import { parse } from "./vendor/jekyll-enough/yaml.mjs";

const FENCE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function split(src) {
  const m = FENCE.exec(src);
  return m ? { yaml: m[1], body: src.slice(m[0].length) } : { yaml: "", body: src };
}
export const join = (yaml, body) => "---\n" + yaml.replace(/\n+$/, "") + "\n---\n\n" + body.replace(/^\n+/, "").replace(/\n*$/, "\n");
export const read = (yaml) => { try { return parse(yaml) || {}; } catch { return {}; } };

// The form: what a writer of this journal decides about a piece. Order is the order shown.
export const FIELDS = [
  { key: "title", label: "Title", kind: "text" },
  { key: "date", label: "Date", kind: "date" },
  { key: "tags", label: "Tags", kind: "tags", hint: "comma separated" },
  { key: "author", label: "Author", kind: "text" },
  { key: "published", label: "Published", kind: "bool" },
  { key: "index", label: "Listed in the index", kind: "bool" },
  { key: "rank", label: "Rank", kind: "number", hint: "higher sorts first" },
];

const quote = (s) => (/^[\w .,'!?()-]*$/.test(s) && !/^(true|false|null|yes|no|~|\d.*)$/i.test(s) && !/^\s|\s$/.test(s) && s !== "" ? s : JSON.stringify(s));
function emit(field, value) {
  if (value === undefined || value === null || value === "") return null;
  switch (field.kind) {
    case "bool": return String(!!value);
    case "number": return String(Number(value));
    case "date": return String(value);
    case "tags": return "[" + value.map((t) => quote(t)).join(", ") + "]";
    default: return quote(String(value));
  }
}

// Set `key` to `value` in the yaml text, touching only that key's own lines. A key written as a block
// (its value on following indented lines) is replaced whole.
export function setKey(yaml, key, value) {
  const field = FIELDS.find((f) => f.key === key) || { key, kind: "text" };
  const out = emit(field, value);
  const lines = yaml.split("\n");
  const at = lines.findIndex((l) => new RegExp("^" + key + "\\s*:").test(l));
  if (at < 0) return out == null ? yaml : yaml.replace(/\n*$/, "") + `\n${key}: ${out}`;
  let end = at + 1;
  while (end < lines.length && /^(\s+|-\s)/.test(lines[end]) && lines[end].trim() !== "") end++;
  lines.splice(at, end - at, ...(out == null ? [] : [`${key}: ${out}`]));
  return lines.join("\n");
}

// What the form shows for a piece. Dates come back from the yaml reader as text; the form wants YYYY-MM-DD.
export function formValues(yaml) {
  const d = read(yaml);
  const v = {};
  for (const f of FIELDS) {
    let x = d[f.key];
    if (f.kind === "tags") x = Array.isArray(x) ? x.map(String) : x ? String(x).split(/[,\s]+/).filter(Boolean) : [];
    if (f.kind === "date" && x) x = String(x).slice(0, 10);
    if (f.kind === "bool") x = x === true || x === "true";
    v[f.key] = x ?? (f.kind === "bool" ? false : "");
  }
  return v;
}

// A new piece: the starter a person fills in. Published false until they say otherwise.
export function starter({ title, author, date }) {
  let y = "";
  y = setKey(y, "date", date);
  y = setKey(y, "title", title);
  y = setKey(y, "author", author);
  y = setKey(y, "tags", []);
  y = setKey(y, "published", false);
  y = setKey(y, "index", true);
  return join(y.replace(/^\n/, ""), "Begin here.\n");
}

export const slugOf = (title) => String(title || "").trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "Untitled";
