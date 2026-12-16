// frame.js: the engine's half of the launch ring (docs/ring.md).
//
// Visited directly, this does nothing. Framed, it tells the page that framed it that a journal page is ready
// (on every page load, so a ring can follow the reader as they move through the journal), and accepts a FACE
// down a MessageChannel port that the ring hands it: one stylesheet of text, adopted as a constructed sheet.
//
// That is the only way a face gets in, and it is safe for the engine to take from anyone. A constructed sheet
// is neither inline style nor a fetched stylesheet, so this page's style-src 'self' stays as it is; and the
// page's own policy (default-src 'self', img-src, font-src) still governs every url() the face names, so a face
// can restyle the journal and reach nothing. Verify-from-anyone, applied to style: a ring needs no trust to give
// a look, and the engine needs none to take one. @import is ignored in a constructed sheet, by the platform.
(function () {
  "use strict";
  if (window.top === window || !window.parent || typeof CSSStyleSheet !== "function" || !("adoptedStyleSheets" in document)) return;
  var MAX = 256 * 1024;   // a face is a stylesheet, not a payload
  var adopted = null;
  var where = function () { return location.pathname + location.search + location.hash; };

  function wear(css) {
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    // The ring's face replaces the one this page wears (the site's, or the engine's neutral one): a face is
    // whole, never a patch over another.
    var own = document.getElementById("face");
    if (own) own.disabled = true;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (s) { return s !== adopted; }).concat([sheet]);
    adopted = sheet;
    return sheet.cssRules.length;
  }
  function unwear() {
    if (adopted) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (s) { return s !== adopted; });
    adopted = null;
    var own = document.getElementById("face");
    if (own) own.disabled = false;
  }

  window.addEventListener("message", function (e) {
    // Only the page that framed this one may hand it a port, and only through the agreed opening.
    if (e.source !== window.parent || !e.data || e.data.type !== "ring-init" || !e.ports || !e.ports[0]) return;
    var port = e.ports[0];
    port.onmessage = function (m) {
      var data = m.data || {};
      var reply = function (o) { o.re = data.type; port.postMessage(o); };
      try {
        if (data.type === "face") {
          var css = String(data.css == null ? "" : data.css);
          if (css.length > MAX) return reply({ error: "a face is at most " + MAX + " characters" });
          reply({ applied: true, rules: wear(css) });
        } else if (data.type === "face-clear") {
          unwear(); reply({ cleared: true });
        }
      } catch (err) { reply({ error: String(err && err.message || err) }); }
    };
    port.postMessage({ type: "hello", path: where(), title: document.title });
  });

  // Carries nothing but where the reader is, so it can go to whoever framed the page.
  function ready() { window.parent.postMessage({ type: "engine-ready", path: where(), title: document.title }, "*"); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, { once: true });
  else ready();
  window.addEventListener("hashchange", ready);
})();
