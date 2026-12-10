# The maker

Every site built with this engine serves a journal maker at `/maker/`. It is a writer's editor that runs entirely in
the browser, works with no connection once opened, and sends finished changes back to the journal's own
repository as one commit. A site gets it by mounting this engine: `bin/sync.sh` copies `maker/` and
`skel/maker-sw.js` in, and `bin/build.sh` writes the two files that describe the site it was built for. The
mounting site changes nothing, and each engine release reaches it on the site's next build.

## What happens on the writer's device

1. **Start.** `/maker/sources.json` lists the site's journals, each with its text, the commit it was built
   from and the repository it belongs to. The writer opens one. Its files are committed into an in-memory
   git (git-enough) and kept in IndexedDB, so the journal is on the device from then on.
2. **Write.** The editor shows the Markdown as it is typed and styles it with the site's own CSS. Front matter
   is a short form above the piece. Saving makes a commit on the device.
3. **Preview.** jekyll-enough builds the journal with this engine's layouts (`engine.json`) and stages the
   result in Cache Storage. The service worker answers the preview frame from that stage at the journal's real
   URLs. A build takes well under a second, and the live site is never touched.
4. **Send.** The commits made since the device took the journal go to GitHub's REST git-data API as one commit
   on the journal's branch, fast-forward only. If someone else changed the same file there first, nothing is
   sent and the writer is told which file. The site shows the change after its next build.

Pieces ejected into their own repositories (gitlinks) are listed but not editable here. Images and exhibits
are not carried; the preview takes them from the live site.

## The token

Sending needs the writer's own fine-grained GitHub token, with Contents: read and write on the journal's
repository and nothing else. It is sent only to api.github.com. It is kept on the device only if the writer
ticks "keep it on this device", and the site never sees it.

## Files

| file | what |
| --- | --- |
| `maker/index.html`, `app.mjs`, `app.css` | the app: Pieces, Write, Preview, History, Send |
| `maker/editor.mjs` | styled-source editor: the text is the model, Markdown marks stay visible |
| `maker/frontmatter.mjs` | front matter as a form, written back without reformatting the rest |
| `maker/site.mjs` | the in-browser build (jekyll-enough plus this engine's filters) and the stage |
| `maker/store.mjs` | IndexedDB: git objects, refs, settings |
| `maker/publish.mjs` | the send, over GitHub's git-data API |
| `maker/site.json` | the site's own config, rendered by Jekyll so the preview uses the site's title and URLs |
| `maker/engine.json` | this engine's layouts, includes and CSS as text. `bin/build.sh` rewrites it into `_site/` on every build. The committed copy serves local work, and `bin/maker-engine.mjs --check` keeps it current. |
| `maker/vendor/` | git-enough, jekyll-enough and markdown-more, copied by `bin/maker-vendor` with their commits in `PINS`. Never edit them here. |
| `skel/maker-sw.js` | the service worker, at the site root because the preview has to own the journal's real paths. Only `/maker/` registers it. |
| `bin/maker-sources.mjs` | runs after Jekyll and writes `_site/maker/sources.json` |
| `test/maker.test.mjs` | the snapshot is current, the worker parses, sources on a throwaway site, the build, the send |

## Limits

- Paragraph history (`_data/` from `bin/stats.sh`) is not built on the device, so those widgets are empty in the
  preview.
- The maker edits what the repository holds. For a journal whose text lives in a data pile (`docs/pile.md`), that is
  the stubs, and sealing stays a step for the writer's own machine, with their keys.
