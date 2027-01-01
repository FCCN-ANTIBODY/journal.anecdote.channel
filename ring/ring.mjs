// a launch ring. One page on your own site that frames a journal engine and hands it your face.
import { fetchDeclaration } from "./declaration.mjs";

const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || "";
const engine = new URL(meta("journal-engine")).origin;
const faceAt = meta("journal-face");
const status = (t) => { const el = document.getElementById("ring-status"); if (el) el.textContent = t; };

const declared = await fetchDeclaration(engine);
if (!declared) status(`${engine} declares no journal; framing it anyway.`);
const face = faceAt ? await fetch(faceAt).then((r) => (r.ok ? r.text() : "")).catch(() => "") : "";

// A path inside the engine, never a URL elsewhere: the fragment is the reader's, so it is checked.
const start = (() => { const h = decodeURIComponent(location.hash.slice(1)); return /^\/(?!\/)/.test(h) ? h : (declared?.frame || "/"); })();
const frame = document.createElement("iframe");
frame.id = "journal"; frame.title = "journal"; frame.src = engine + start;
document.body.append(frame);

window.ring = { engine, declared, faced: 0, last: null };
window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow || e.origin !== engine || !e.data || e.data.type !== "engine-ready") return;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }) => {
    if (data.type === "hello" && face) port1.postMessage({ type: "face", css: face });
    if (data.re === "face") { window.ring.faced++; window.ring.last = data; if (data.error) status("the journal refused this face: " + data.error); }
  };
  frame.contentWindow.postMessage({ type: "ring-init" }, engine, [port2]);
  if (typeof e.data.path === "string" && e.data.path.startsWith("/")) history.replaceState(null, "", "#" + e.data.path);
  if (e.data.title) document.title = e.data.title;
});
