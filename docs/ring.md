# The launch ring

A journal on its own domain does not have to build or host the engine. It can be a **launch ring**: one page
on its own site that frames a journal engine's site and hands it the journal's **face**, its look. The engine
does everything else: the pages, the git history, the maker. The face is the site's. A journal served
directly and a journal seen through a ring are the same pages; only the face differs.

## The handshake

| step | who | what |
| --- | --- | --- |
| 1 | ring | fetches the engine's declaration: `/.well-known/journal.yml`, then `/journal.yml` |
| 2 | ring | frames the path the declaration names (`frame:`), or the path in its own `#fragment` |
| 3 | engine page | posts `{type: "engine-ready", path, title}` to its parent, on every page load and hash change |
| 4 | ring | posts `{type: "ring-init"}` to the frame with a `MessageChannel` port, to the engine's origin only |
| 5 | engine page | answers `{type: "hello", path, title}` on the port |
| 6 | ring | sends `{type: "face", css}`; the page adopts it and answers `{re: "face", applied, rules}` or `{re: "face", error}` |

`{type: "face-clear"}` takes the face off again. The engine accepts a port only from the window that framed
it, and a face of at most 256 KB.

The engine's half is `js/frame.js`, loaded by every page. Visited directly, it does nothing. The ring's half
is `ring/`: `index.html`, `ring.mjs`, `declaration.mjs`, `ring.css` and an example `face.css`. A site copies
that folder to its root, sets two metas (`journal-engine`, `journal-face`), names the engine in its page's
`frame-src` and `connect-src`, and writes its face.

## Why a face is safe to take from anyone

A face is CSS, handed over as text and adopted as a **constructed stylesheet**. That is neither inline style
nor a fetched sheet, so the engine's `style-src 'self'` is untouched. Every `url()` in the face is governed by
the engine page's own policy (`default-src 'self'`, `img-src`, and `font-src`, which falls back to
`default-src`). So a face can restyle the journal and reach nothing outside the engine's origin. A ring needs no
trust to hand one in, and the engine needs none to take one. `@import` is ignored in a constructed sheet. The
face replaces the stylesheet the page wears directly (`<link id="face">`); it never layers over it.

Fonts and images a face names must therefore be on the engine's origin. `fonts/` is the shelf for that.

Proven in Chromium before it was built here: DiscoveryWritten/notes, branch `journal.anecdote.channel`,
`journal.anecdote.channel/lab/launch-ring/` (11 claims), and its study `study/launch-ring.md`.

## The declaration

`skel/journal.yml` is rendered by Jekyll, so its ring keys come from the site's config:

| key | from | means |
| --- | --- | --- |
| `posture` | `posture:` in `_config.yml` (default `face`) | `face`: one journal, ready to read or write. `sheaf`: a scratchpad intake |
| `frame` | the engine | the path a ring starts at |
| `face.wears` | `face:` | the stylesheet the site wears when visited directly |
| `face.accepts` | the engine | `port`: the handshake above |
| `csp` | `_includes/csp.html` | the policy every page enforces, the same string the layout's meta carries |
| `engine_commit` | `bin/build.sh` | the engine commit the build used |

`bin/build.sh` mirrors the built file at `/.well-known/journal.yml`. The file is the artifact, and the
`.well-known` path is only one place it is served. GitHub Pages serves it with
`Access-Control-Allow-Origin: *`, so a ring on another origin can read it. A host that does not send that header
must, or the ring frames the start page without reading the declaration.

## What a ring does not change

- **Storage.** The engine framed under a ring's site gets storage partitioned under that site. A maker opened
  inside a ring keeps its journal apart from the same maker visited directly. That is the browsers' rule, and
  it is what keeps one ring's journal from seeing another's.
- **Who may frame.** `frame-ancestors` cannot be set from a meta policy, so an engine site on GitHub Pages can
  be framed by anyone. Framing gives a ring a look and nothing else. A host that sets headers may pin
  `frame-ancestors`; that is policy, and it ships off.
