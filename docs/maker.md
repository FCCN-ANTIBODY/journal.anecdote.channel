# The maker

Every site built with this engine serves a journal maker at `/maker/`. It is a writer's editor that runs entirely in
the browser. It clones the journal's repository onto the device once, and from then on the device is the
journal's origin: no account, no token, and no connection needed. A site gets it by mounting this engine:
`bin/sync.sh` copies `maker/` and `skel/maker-sw.js` in, and `bin/build.sh` writes the files that describe the
site it was built for. The mounting site changes nothing, and each engine release reaches it on the site's next
build.

## Two doors

The first screen offers two different things, and says which is which:

- **Your own journal.** Start one from nothing on this device: a repository of the writer's own (a README, the
  author's sitemap, then pieces at its root), mounted at `journal/<folder>` for the preview. It has no remote and
  no name anyone else knows until the writer carries it somewhere others can clone it. No site has to publish a
  journal for this door to work, so a bare host is ready to be written in.
- **This site's journals.** What the site publishes, cloned once (below). Reading needs nothing. What the writer
  makes here stays on the device until they carry it to the journal's keeper.

The device holds one journal per site: whichever door the writer took first.

## What happens on the writer's device

1. **Clone, once** (the site's door). `/maker/sources.json` lists the site's journals. A journal with its own repository (a
   submodule) has a pack beside it, `/maker/<name>.pack`, written by the site's build with real git: every
   commit and tree of its history and every text blob. The device reads that one same-origin file, resolves
   its deltas, checks every object id (git-enough's `unpack.mjs`), and keeps it all in IndexedDB. Binary blobs
   (exhibits, audio) are left out of the pack; their tree entries stay, so nothing the device commits drops
   them, and the preview takes them from the live site. A journal kept inside the site's own repository
   carries its text in `sources.json` instead and starts on the device as a fresh root commit. Nothing is
   pulled into the device again after this.
2. **Write.** The editor shows the Markdown as it is typed and styles it with the site's own CSS. Front matter
   is a short form above the piece. Saving makes a commit on the device: the previous tree with the changed
   files laid over it.
3. **Preview.** jekyll-enough builds the whole site the way the site's own build lays it out: the site's own
   layer (its pages, `_includes/`, `_data/`, carried in `sources.json` as `layer`), this engine's files over
   it (`engine.json`, as `bin/sync.sh` copies them in last), and the journal at its mount. It stages the
   result in Cache Storage. The service worker answers the preview frame from that stage at the journal's real
   URLs. A build takes well under a second, and the live site is never touched.
4. **Carry it off, when you choose.** The Origin tab makes a git bundle of the commits made on the device, with
   the commit it was cloned at as the bundle's prerequisite. Any git takes it in
   (`git fetch <file>.bundle main`), and real git verifies it in `test/maker.test.mjs`.

5. **A public copy, when you choose.** On the Write tab, *Public copy* renders the piece as of its last save, with
   this engine's includes and filters, into one file: the descriptive front matter (title, author, date, tags), the
   journal, the piece and the commit it is of, then the rendered body. It holds no template syntax, so a site that
   publishes copies shows it as it is, with no build and no engine of its own. Exhibits do not travel in it.

The maker asks the browser to keep its storage (`navigator.storage.persist()`). On a phone, add `/maker/` to
the home screen and open it from there: iOS keeps a home-screen app's storage, and Safari's own storage is
separate from it and can be cleared. Pieces ejected into their own repositories (gitlinks) are listed but not
editable here.

## Files

| file | what |
| --- | --- |
| `maker/index.html`, `app.mjs`, `app.css`, `manifest.webmanifest` | the app: Pieces, Write, Preview, History, Origin |
| `maker/editor.mjs` | styled-source editor: the text is the model, Markdown marks stay visible |
| `maker/frontmatter.mjs` | front matter as a form, written back without reformatting the rest |
| `maker/site.mjs` | the in-browser build (jekyll-enough plus this engine's filters) and the stage |
| `maker/store.mjs` | IndexedDB: git objects, refs, settings |
| `maker/copy.mjs` | a piece's public copy, and reading one back |
| `maker/clone.mjs` | the one-time clone from the site's pack, and the bundle that carries the device's commits |
| `maker/site.json` | the site's own config, rendered by Jekyll so the preview uses the site's title, URLs, face and constitution |
| `maker/engine.json` | this engine's layouts, includes and CSS as text. `bin/build.sh` rewrites it into `_site/` on every build. The committed copy serves local work, and `bin/maker-engine.mjs --check` keeps it current. |
| `maker/vendor/` | git-enough (objects, repo, read, pack, unpack, inflate), jekyll-enough and markdown-more, copied by `bin/maker-vendor` with their commits in `PINS`. Never edit them here. |
| `skel/maker-sw.js` | the service worker, at the site root because the preview has to own the journal's real paths. Only `/maker/` registers it. |
| `bin/maker-sources.mjs` | runs after Jekyll and writes `_site/maker/sources.json` and one pack per cloned journal |
| `test/maker.test.mjs` | the snapshot is current, the worker parses, sources and pack on a throwaway site, clone, commit and bundle checked by real git, the build, and no account anywhere |

## Limits

- Paragraph history (`_data/` from `bin/stats.sh`) is not built on the device, so those widgets are empty in the
  preview.
- The maker edits what the repository holds. For a journal whose text lives in a data pile (`docs/pile.md`), that is
  the stubs, and sealing stays a step for the writer's own machine, with their keys.
