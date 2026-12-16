# Orientation

This repository is the **Journal engine**: the shared, content-less Jekyll machinery a civic node
mounts at `.journal-engine/` to render its own self-hosted public record. It ships layouts,
includes, plugins, assets, `skel/` boilerplate, and `bin/` build scripts — never articles. A
mounting site supplies content under `journal/`, where disk path == URL path, and the engine
enriches each piece with per-paragraph git history generated into `_data/`. It carries no role in
the federation lifecycle — it is how a node *publishes*, not how it federates.

## NAME — where a site says it belongs

`/NAME` at a site root is one line, no scheme, no trailing slash: the canonical name that build is
meant to be reached at.

    antibody.fort-collins.colorado.anecdote.channel

It is deliberately NOT `CNAME`. A CNAME asserts one host is an alias of another; **canonical here
means a proven copy, not the only copy.** The same branch may legitimately be mirrored to a
different apex, and both are canonical because both are provably the same bytes — a claim CNAME's
meaning cannot carry. Truncating the C is the signal: same shape, different promise, and plain to a
reader who has never heard of either.

It is **site-owned, not engine-owned**, so it is not in `skel/` and `bin/sync.sh` will never write
or overwrite it. An address belongs to the site, not to any role it fills: a node running no Atlas
still has one, and a node running three roles has one address rather than three that can disagree.
That is why `url:` came out of the role declarations.

It is per-branch content. One repository serving several places branches per destination and each
branch carries its own NAME, so the number of branches is the number of nodes — disclosed rather
than inferred. A push whose NAME is addressed elsewhere is mail for another party.

## The role declares itself

`skel/journal.yml` is synced to every mounting site's root, so a journal says what it is at a
fetchable path — the same shape and the same place as a node's `atlas.yml`, `tell.yml` and
`antidote.yml`. Before it, a journal was the only role indistinguishable from any static site on
the wire, and anything cataloguing the constellation had to guess: sniff the markup, or be told
out of band by a human keeping a list. Both compute an answer the node should declare.

The roles are not exclusive — a civic node self-hosting several publishes several of these files,
and that is the honest description of it. Nothing reads `journal.yml` to decide access; it is a
statement of what a site is, not a permission, and a reader may disbelieve it.

## The engine has no face of its own

A journal's look is not the engine's. `css/face.css` is the engine's neutral face: the color variables in grays,
and no typefaces behind the names `JournalFont` and `ArticleFont`, so the fallbacks the tool lists apply. The
rest of `css/` is the tool (history, references, figures, media, the layouts' structure), and the git data it
shows is part of the tool, not anyone's flourish. A site wears its own face by naming one stylesheet in `face:`
in its `_config.yml`, at a path the site owns. The layouts link it **instead of** `css/face.css`, so a face is
whole, never a patch. `css/face.css` lists what a face defines.

What else a mounting site may supply, and what happens without it:

| site-owned | without it |
| --- | --- |
| `face:` and its stylesheet | the neutral face |
| `_includes/constitution/readme.md`, `license.md` | the root page shows neither section (`_plugins/site-owned.rb` sets `site.constitution`) |
| `civic_node`, `civic_abbr`, `civic_tag`, `license_badge` | no civic banner, no badge; labels are the title alone |
| `repo_url`, `repo_name` / `search_repos` | no Issues, Wiki, Code or Search links |
| journals under `journal/` | the root page says nothing is written yet and points at `/maker/`, where a writer starts their own |

This is what makes a bare host possible: a site with a `_config.yml` holding a title, a `NAME` and nothing else
builds, and is ready to be written in (`test/bare-host.test.rb`).

## A journal can be worn from another site

A site does not have to build this engine to have a journal. A **launch ring** (`ring/`, `docs/ring.md`) is one
page on its own domain that frames an engine site and hands each page its face over a `MessageChannel` port.
Every page answers framed (`js/frame.js`): it says when it is ready, adopts the face as a constructed stylesheet
in place of the one it wears, and its own policy decides what that face can reach. `journal.yml` tells a ring
what it is framing (`posture`, `frame`, `face`, `csp`, `engine_commit`) and `bin/build.sh` mirrors it at
`/.well-known/journal.yml`. The CSP lives once, in `_includes/csp.html`, for the layout and the declaration.

## Where the truth is, in reading order

1. **Demos before docs.** The constellation's capability index is the demo shelf in
   [`anecdote.channel`](https://github.com/FCCN-ANTIBODY/anecdote.channel) (`composer/*-demo.html`,
   `viewer/`, `git-enough/`, `reducer/demo.mjs` — its `AGENTS.md` carries the table). This engine
   has no standalone demo: it is exercised by building a mounting site (`bin/serve.sh` /
   `bin/build.sh` from a site root, e.g. civic-node). `widget/public.html` is the one
   self-contained viewable fragment — the baked, dormant baseline widget.
2. **Open issues are urgent** — a live problem with the current implementation, ahead of the
   deferred backlog. Roadmapping lives in the documents (civic-node `VISION.md`), not in issues.
3. **The deferred half lives in one place** — civic-node
   [`OPEN-QUESTIONS.md`](https://github.com/FCCN-ANTIBODY/civic-node/blob/main/OPEN-QUESTIONS.md).
4. **The consumer defines correctness.** civic-node's `AGENTS.md` ("engines are hidden; content is
   canonical") is the other half of this file: site-specific assets are *synced in from here* at
   build time — change the engine, never the synced copies downstream.

## The offline origin is the destination

Capability is migrating off GitHub and down to the operator's device (the anecdote.channel PWA —
which even carries `jekyll-enough/`, a vendorless in-browser counterpart to this build). The
composite actions here (`build`, `build-intermediates`, `advance-engine`, `advance-submodules`,
`widget`) are being
**kept as a declarative definition of the publish pipeline** — a configuration input an operator
or the offline origin can read and mirror — not as the presumed runtime. Support them; don't
deepen reliance on them.

## Where intuition goes wrong here

- **Assets here are named for their OWNER, not their location.** `css/engine.css` was
  `css/site.css`, which read as *the mounting site's* stylesheet and is the opposite of what
  it is. A node that opens its built output and sees `engine.css` knows immediately whose it
  is, and that declining to load it is a choice rather than a mistake. The same trap is still
  set by the directory names — `css/`, `js/`, `fonts/`, `img/` sit at a mounting site's root
  under names that claim to be the site's, and a node's `.gitignore` written against them will
  swallow the site's own. That one has already happened.

- **This is an engine, not a site.** There is no `.github/workflows/` here on purpose — mounting
  nodes `uses:` the composite actions. There is also no README; the excludes in `_config.yml`
  anticipate a mounting site's files.
- **Config layering is the contract.** A site's `_config.yml` layers over the engine's
  (`--config eng/_config.yml,_config.yml`); the `journal` key is simultaneously the content dir,
  the URL base, and the `_data`/git namespace.
- **The `publish` → `journal` mount migration is half-done.** `_config.yml` says the old
  `publish` indirection is gone, but `_plugins/antibody.rb` still reads and defaults to
  `"publish"`. Don't take either side as settled without checking the consumer; finishing the
  migration means fixing the plugin *and* the doc-comments together.
- **The widget convention is bake-time.** `widget/public.html` is the static dataless baseline a
  node embeds by bumping this submodule's pin; the data-filled fragment is rendered by
  `.github/actions/widget` in the *node's* build — never live-fetched.

## Built here — reuse, don't rebuild

`bin/build.sh` / `bin/serve.sh` / `bin/sync.sh` (engine-asset sync into a site root),
`bin/stats.sh` + `bin/stat-*` (per-piece git-history `_data` generation), `_plugins/antibody.rb`
(internal-url data keys, soft link-downgrade), `_plugins/piece-citation.rb` (`{% raw_include %}`),
`bin/pile-graduate.mjs` / `pile-publish.mjs` / `pile-splash.mjs` + `bin/pile-core.mjs` (a journal's text
sealed in its own data pile, disclosed by `core.json`, rebuilt and proven at build time; the crypto is data-pile's,
mounted at `.pile-engine/`; see `docs/pile.md`),
`maker/` + `skel/maker-sw.js` + `bin/maker-sources.mjs` / `maker-engine.mjs` / `maker-vendor` (the offline
journal maker every mounting site serves at `/maker/`: write, preview with this engine's layouts through
jekyll-enough, on a clone of the journal's repository that makes the writer's device its origin, with no
account; see `docs/maker.md`),
`bin/build-intermediates` (the portable form of what a journal has cut — arrangement and
recorded pins, never prose), and the composite actions `build` (with `try_latest` +
last-known-good fallback), `build-intermediates`, `advance-engine`, `advance-submodules`,
`widget`.

`build-intermediates` is the clearest example of the glove: the action writes into the
repository wearing it, never into this one, and what it emits is INERT — front matter plus
plain markdown, no template syntax — so a consumer needs to trust nothing to render it.
It carries the cited pieces as well as the arrangement, because the tier above bakes the
issues and has to see the letters. A carried piece is reduced: the keys that DESCRIBE it
travel (title, author, date, tags) and the claims on a URL SPACE do not (permalink,
redirect_from, redirect_to), because those belong to whichever site first published it and
nothing was ever moved. The layout goes too — a piece must not have to know who is
publishing it.

A carried piece keeps its tags. `{% include cite.html %}`, `figure.html` and the rest of
`_includes/` are how a piece written for this engine cites, shows and links; stripping or
refusing them would hand upward a letter that is not the one that ran. It used to be refused
at this step, and the first real citation to arrive with a citation block in it was refused.
## Working notes

Studies, findings and scratch code for this project go in the private notes repo,
[DiscoveryWritten/notes](https://github.com/DiscoveryWritten/notes), on its `journal.anecdote.channel` branch. They do not go in
this repo, on notes' `main`, or on any other branch there. Follow `CONVENTIONS.md` at the root of that branch.
In short:

- Notes about this repo go in `journal.anecdote.channel/` there: `journal.anecdote.channel/study/` for writing, `journal.anecdote.channel/lab/` for scratch code.
- Notes about another repo go in a root folder named after that repo, on the same `journal.anecdote.channel` branch.
- If you have to push a `claude/...` branch, open its pull request with base `journal.anecdote.channel`, never `main` and never
  another `claude/...` branch.
- If you cannot reach DiscoveryWritten/notes, say so and keep the notes in your reply. Do not start another
  notes branch.
