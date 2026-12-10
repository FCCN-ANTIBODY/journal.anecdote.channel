// editor.mjs — Markdown you can see, styled by the journal's own CSS.
//
// Not a WYSIWYG. Every character of the source stays on screen: `**` is still there, `## ` is still
// there, a link still shows its `](url)`. What changes is that each block and each span is drawn as the
// element the build will make of it, inside `<article class="content">`, so the engine's stylesheet
// applies while you write. A paragraph's first `<strong>` comes up in the journal font at 1.8em because
// `article > p > strong:first-child` says so, not because this editor knows about it.
//
// The model is the source string. The DOM is a rendering of it and is re-derived after every change,
// one changed block at a time; the caret is carried across as a character offset into the source.
// Invariant: serialize(article) === source. Every marker is a real character inside a styled span.

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mk = (s) => `<span class="mk">${esc(s)}</span>`;

// ---- inline ------------------------------------------------------------------------------------------
// One alternation, earliest match wins. Groups: 1-2 code · 3 liquid · 4-5 image · 6-7 link ·
// 8-9 strong · 10-11 em · 12 del · 13 raw html tag.
const INL = /(`+)([^`][\s\S]*?)\1(?!`)|(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})|!\[([^\]]*)\]\(([^)]*)\)|\[((?:[^\[\]]|\[[^\]]*\])*)\]\(([^)]*)\)|(\*\*|__)(?=\S)([\s\S]*?\S)\8|(\*|(?<!\w)_)(?=\S)([\s\S]*?\S)\10(?!\w)|~~(?=\S)([\s\S]*?\S)~~|(<\/?[A-Za-z][^>\n]*>)/g;

export function inline(s) {
  let out = "", at = 0, m;
  INL.lastIndex = 0;
  while ((m = INL.exec(s))) {
    out += esc(s.slice(at, m.index));
    if (m[1]) out += `<code>${mk(m[1])}${esc(m[2])}${mk(m[1])}</code>`;
    else if (m[3]) out += `<span class="liq">${esc(m[3])}</span>`;
    else if (m[5] !== undefined && m[0].startsWith("!")) out += `<span class="img">${mk("![")}${esc(m[4])}${mk("](" + m[5] + ")")}</span>`;
    else if (m[7] !== undefined) out += `<a>${mk("[")}${inline(m[6])}${mk("](" + m[7] + ")")}</a>`;
    else if (m[8]) out += `<strong>${mk(m[8])}${inline(m[9])}${mk(m[8])}</strong>`;
    else if (m[10]) out += `<em>${mk(m[10])}${inline(m[11])}${mk(m[10])}</em>`;
    else if (m[12]) out += `<del>${mk("~~")}${inline(m[12])}${mk("~~")}</del>`;
    else if (m[13]) out += mk(m[13]);
    at = m.index + m[0].length;
    INL.lastIndex = at;
  }
  return out + esc(s.slice(at));
}

// ---- blocks ------------------------------------------------------------------------------------------
// The source splits into segments, each one DOM element, each remembering the separator that follows it
// ("\n\n" between chunks, "\n" where a heading or list interrupts a chunk without a blank line).
const ITEM = /^\s*([-*+]|\d+[.)])\s/;
const kindOf = (line) => /^#{1,6}\s/.test(line) ? "h" : ITEM.test(line) ? "li" : /^>/.test(line) ? "q"
  : /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) ? "hr" : "p";

export function segments(src) {
  const chunks = src.split("\n\n");
  // a fenced code chunk swallows blank lines until it closes
  for (let i = 0; i < chunks.length; i++) {
    const fences = (c) => (c.match(/^```/gm) || []).length;
    if (/^```/.test(chunks[i])) while (fences(chunks[i]) % 2 && i + 1 < chunks.length) chunks.splice(i, 2, chunks[i] + "\n\n" + chunks[i + 1]);
  }
  const segs = [];
  chunks.forEach((chunk, ci) => {
    const last = ci === chunks.length - 1;
    if (/^```/.test(chunk)) return segs.push({ kind: "fence", src: chunk, sep: last ? "" : "\n\n" });
    if (/^\s*(<(?!\/?(strong|em|a|u|b|i|br|code|del|sup|sub|span)\b)[a-zA-Z/!]|\{%)/.test(chunk)) return segs.push({ kind: "raw", src: chunk, sep: last ? "" : "\n\n" });
    const lines = chunk.split("\n");
    let run = null;
    const push = () => { if (run) segs.push(run); };
    for (const line of lines) {
      let k = kindOf(line);
      if (run && run.kind === "li" && k === "p" && /^\s+\S/.test(line)) k = "li";   // continuation
      if (run && run.kind === "q" && k === "p" && line.trim()) k = "q";            // lazy quote
      if (run && run.kind === k && k !== "h" && k !== "hr") { run.src += "\n" + line; continue; }
      push(); if (run) run.sep = "\n";
      run = { kind: k, src: line, sep: "" };
    }
    push();
    run.sep = last ? "" : "\n\n";
  });
  return segs;
}

const pad = (s) => (s === "" || s.endsWith("\n") ? "<br data-pad>" : "");
function renderSeg(seg) {
  const s = seg.src, a = ` data-sep="${seg.sep === "\n" ? "n" : seg.sep === "" ? "" : "nn"}" data-kind="${seg.kind}"`;
  switch (seg.kind) {
    case "h": {
      const m = /^(#{1,6})(\s+)([\s\S]*)$/.exec(s);
      return `<h${m[1].length}${a}>${mk(m[1] + m[2])}${inline(m[3])}${pad(s)}</h${m[1].length}>`;
    }
    case "li": {
      const items = []; for (const l of s.split("\n")) (ITEM.test(l) || !items.length) ? items.push(l) : (items[items.length - 1] += "\n" + l);
      const ordered = /^\s*\d/.test(items[0]);
      return `<${ordered ? "ol" : "ul"}${a}>` + items.map((it) => {
        const m = /^(\s*(?:[-*+]|\d+[.)])\s)([\s\S]*)$/.exec(it) || [, "", it];
        return `<li>${mk(m[1])}${inline(m[2])}${pad(it)}</li>`;
      }).join("") + `</${ordered ? "ol" : "ul"}>`;
    }
    case "q": {
      const body = s.split("\n").map((l) => { const m = /^(>\s?)([\s\S]*)$/.exec(l); return m ? mk(m[1]) + inline(m[2]) : inline(l); }).join("\n");
      return `<blockquote${a}><p>${body}${pad(s)}</p></blockquote>`;
    }
    case "hr": return `<p class="rule"${a}>${mk(s)}</p>`;
    case "fence": case "raw": return `<pre class="${seg.kind}"${a}>${esc(s)}${pad(s)}</pre>`;
    default: return `<p${a}>${inline(s)}${pad(s)}</p>`;
  }
}

// ---- the DOM <-> source mapping ----------------------------------------------------------------------
// A list's items are joined by "\n" (the newline lives between <li>s, not inside them); everything else
// is its own textContent. <br data-pad> carries no text.
const isList = (el) => el.tagName === "UL" || el.tagName === "OL";
const sepOf = (el) => (el.dataset && el.dataset.sep === "n" ? "\n" : el.dataset && el.dataset.sep === "" ? "" : "\n\n");
const textOfFrag = (root, list) => list ? [...root.children].map((li) => li.textContent).join("\n") : root.textContent;
const segSource = (el) => textOfFrag(el, isList(el));

function localOffset(el, node, off) {
  const r = document.createRange(); r.setStart(el, 0); r.setEnd(node, off);
  const frag = r.cloneContents();
  if (!isList(el)) return frag.textContent.length;
  const lis = [...frag.childNodes].filter((n) => n.nodeType === 1);
  return lis.length ? lis.map((li) => li.textContent).join("\n").length : 0;
}
function placeIn(el, off) {
  let host = el;
  if (isList(el)) {
    const lis = [...el.children];
    for (const li of lis) { const n = li.textContent.length; if (off <= n || li === lis[lis.length - 1]) { host = li; break; } off -= n + 1; }
  }
  const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  let t, lastT = null;
  while ((t = w.nextNode())) { lastT = t; if (off <= t.length) return [t, off]; off -= t.length; }
  return lastT ? [lastT, lastT.length] : [host, 0];
}

// ---- the editor --------------------------------------------------------------------------------------
export function createEditor(article, { onChange = () => {} } = {}) {
  let source = "", segs = [];
  let undo = [], redo = [], lastPush = 0, lastGrouped = false, composing = false;

  article.contentEditable = "true";
  article.spellcheck = true;

  function serialize() {
    const els = [...article.children];
    return els.map((el, i) => segSource(el) + (i < els.length - 1 ? sepOf(el) : "")).join("");
  }
  function caret() {
    const sel = getSelection();
    if (!sel.rangeCount || !article.contains(sel.anchorNode)) return null;
    const pos = (node, off) => {
      let el = node.nodeType === 1 ? node : node.parentElement;
      if (el === article) { const child = article.children[Math.min(off, article.children.length - 1)]; return child ? globalOf(child, 0) + (off >= article.children.length ? segSource(child).length : 0) : 0; }
      while (el.parentElement !== article) el = el.parentElement;
      return globalOf(el, localOffset(el, node, off));
    };
    const r = sel.getRangeAt(0);
    return [pos(r.startContainer, r.startOffset), pos(r.endContainer, r.endOffset)];
  }
  function globalOf(el, local) {
    let g = 0;
    for (const e of article.children) { if (e === el) return g + local; g += segSource(e).length + sepOf(e).length; }
    return g + local;
  }
  function setCaret(start, end = start) {
    const at = (g) => {
      const els = [...article.children];
      for (const e of els) {
        const n = segSource(e).length;
        if (g <= n || e === els[els.length - 1]) return placeIn(e, Math.min(g, n));
        g -= n + sepOf(e).length;
        if (g < 0) return placeIn(e, n);
      }
      return [article, 0];
    };
    const r = document.createRange();
    r.setStart(...at(start)); r.setEnd(...at(end));
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }

  // Re-render only the segments that changed, then put the caret back where it was in the source.
  function render(next, sel) {
    const nseg = segments(next);
    let a = 0; while (a < segs.length && a < nseg.length && segs[a].src === nseg[a].src && segs[a].sep === nseg[a].sep && segs[a].kind === nseg[a].kind) a++;
    let b = 0; while (b < segs.length - a && b < nseg.length - a && segs[segs.length - 1 - b].src === nseg[nseg.length - 1 - b].src && segs[segs.length - 1 - b].sep === nseg[nseg.length - 1 - b].sep && segs[segs.length - 1 - b].kind === nseg[nseg.length - 1 - b].kind) b++;
    const els = [...article.children];
    const html = nseg.slice(a, nseg.length - b).map(renderSeg).join("");
    const tmp = document.createElement("template"); tmp.innerHTML = html;
    const before = els[els.length - b] || null;
    // the DOM may hold stray elements the browser made; drop everything between the kept ends
    for (let i = a; i < els.length - b; i++) els[i].remove();
    article.insertBefore(tmp.content, before && before.parentNode === article ? before : null);
    segs = nseg; source = next;
    if (sel) setCaret(...sel);
  }

  function commitEdit(next, sel, { group = false } = {}) {
    const now = Date.now();
    // typing groups into one undo step; anything else (Enter, paste, a list ending) is its own step
    if (!group || !lastGrouped || now - lastPush > 800) { undo.push({ source, sel: caret() }); if (undo.length > 300) undo.shift(); redo = []; }
    lastPush = now; lastGrouped = group;
    render(next, sel);
    onChange(source);
  }
  function replace(start, end, text) {
    commitEdit(source.slice(0, start) + text + source.slice(end), [start + text.length, start + text.length], { group: text.length <= 1 });
  }

  article.addEventListener("beforeinput", (e) => {
    const sel = caret(); if (!sel) return;
    const [s, t] = sel;
    switch (e.inputType) {
      case "insertParagraph": case "insertLineBreak": {
        e.preventDefault();
        // continue a list item; an empty item ends the list
        const lineStart = source.lastIndexOf("\n", s - 1) + 1;
        const line = source.slice(lineStart, s);
        const m = /^(\s*)([-*+]|(\d+)([.)]))\s+(.*)$/.exec(line);
        if (m && !m[5].trim()) return commitEdit(source.slice(0, lineStart) + source.slice(s), [lineStart, lineStart]);
        const bullet = m ? m[1] + (m[3] ? (Number(m[3]) + 1) + m[4] : m[2]) + " " : "";
        return replace(s, t, "\n" + bullet);
      }
      case "insertFromPaste": case "insertFromDrop": case "insertReplacementText": {
        const text = (e.dataTransfer && e.dataTransfer.getData("text/plain")) ?? e.data;
        if (text == null) return;
        e.preventDefault();
        const [rs, rt] = e.getTargetRanges && e.getTargetRanges()[0] && e.inputType === "insertReplacementText" ? targetOffsets(e) : [s, t];
        return replace(rs, rt, text.replace(/\r\n?/g, "\n"));
      }
      case "deleteContentBackward": case "deleteContentForward": {
        if (composing) return;
        e.preventDefault();
        if (s !== t) return replace(s, t, "");
        if (e.inputType === "deleteContentBackward" && s > 0) { const n = /[\uDC00-\uDFFF]/.test(source[s - 1] || "") ? 2 : 1; return replace(s - n, s, ""); }
        if (e.inputType === "deleteContentForward" && s < source.length) { const n = /[\uD800-\uDBFF]/.test(source[s] || "") ? 2 : 1; return replace(s, s + n, ""); }
        return;
      }
      case "deleteByCut": e.preventDefault(); return replace(s, t, "");
      case "historyUndo": e.preventDefault(); return doUndo();
      case "historyRedo": e.preventDefault(); return doRedo();
      case "insertText": {
        if (composing || !e.data) return;
        e.preventDefault();
        return replace(s, t, e.data);
      }
      default: return;   // let the browser do it; `input` re-derives from the DOM
    }
  });
  function targetOffsets(e) {
    const r = e.getTargetRanges()[0];
    const pos = (node, off) => { let el = node.nodeType === 1 ? node : node.parentElement; while (el.parentElement !== article) el = el.parentElement; return globalOf(el, localOffset(el, node, off)); };
    return [pos(r.startContainer, r.startOffset), pos(r.endContainer, r.endOffset)];
  }
  // Whatever the browser did by itself (IME, autocorrect, spell fixes), read it back from the DOM.
  article.addEventListener("input", () => {
    if (composing) return;
    const next = serialize();
    if (next === source) return;
    const sel = caret();
    undo.push({ source, sel }); redo = [];
    segs = [];                      // the DOM is no longer a trusted rendering: redraw it whole
    article.innerHTML = "";
    render(next, sel);
    onChange(source);
  });
  article.addEventListener("compositionstart", () => { composing = true; });
  article.addEventListener("compositionend", () => { composing = false; article.dispatchEvent(new Event("input")); });
  article.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); wrap("**"); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") { e.preventDefault(); wrap("*"); }
  });
  function wrap(m) {
    const sel = caret(); if (!sel) return;
    const [s, t] = sel;
    commitEdit(source.slice(0, s) + m + source.slice(s, t) + m + source.slice(t), [s + m.length, t + m.length]);
  }
  function doUndo() { const u = undo.pop(); if (!u) return; redo.push({ source, sel: caret() }); render(u.source, u.sel); onChange(source); }
  function doRedo() { const r = redo.pop(); if (!r) return; undo.push({ source, sel: caret() }); render(r.source, r.sel); onChange(source); }

  return {
    set(text) { segs = []; article.innerHTML = ""; undo = []; redo = []; render(text, null); },
    get: () => source,
    wrap,
    check: () => serialize() === source,
  };
}
