# A journal's text in its own data pile

A journal can keep every piece's text sealed in a data pile it carries itself: one drop source per piece, each
chunk of the body sealed under its own key. What the site publishes is then a choice about keys. Each piece's
`core.json` names the keys it discloses, so anyone can open the pile and check that the piece is exactly what
was sealed. A passage held back shows as an outline (`_includes/withheld.html`) with the writer's reason.

The cryptography is data-pile's. The journal mounts it at `.pile-engine/` (or names it with `--pile-engine` /
`$PILE_ENGINE`). `drop-pack --name-by-hash --pad 32` seals, `feed-open.mjs` verifies and opens, and `bin/rekey`
hands the pile to a new key pair without touching a block. This engine owns the journal's half, and none of it
does any cryptography:

| file | verb | what |
| --- | --- | --- |
| `bin/pile-core.mjs` | shared | the grid, the snap, pad/v1 digests, the mirror's `compose()`, `pile.yml`, addressing. Pure; node and browser. |
| `bin/pile-graduate.mjs` | Graduate | grid each piece and hand data-pile only the chunks no block holds yet; write a revision when the block list changes |
| `bin/pile-publish.mjs` | Publish | check every block against the true text, then write `core.json`, the mirror (when withholding), and `pile.yml`'s list |
| `bin/pile-splash.mjs` | Build | from `pile.yml` alone, fetch every resource, verify it, and write the journal as a tree to render |
| `bin/pile-node.mjs` | shared | finding data-pile, the `ssh-keygen` signature seam, origins (`dir:`, `git:`, raw `https:`) |
| `test/pile.test.mjs` | — | the pure half, and the three verbs end to end on real data-pile, age and ssh-keygen |

A site serves `pile.yml`, `keys/` and every `core.json` on purpose. They are the journal's dated, signed claim of
what it sealed, and the keys it has published. Why that is the point, and what a reader runs to check it:
data-pile's [`docs/public-face.md`](https://github.com/FCCN-ANTIBODY/data-pile/blob/main/docs/public-face.md).

## The grid is the format's

Every paragraph break cuts. Inside a paragraph, a cut falls at a word gap where a gear hash of the preceding bytes
hits a mask, between 48 and 384 bytes (128 on average). An edit therefore disturbs only the chunks around it. The
other chunks keep their block, their hash and their published key, and graduating unchanged text changes
nothing. These numbers are written in `pile.yml`, and the tools refuse a pile that declares others. Changing
them re-chunks every journal, so they are never set per piece.

A redaction snaps outward to whole chunks, with a floor of two. `pile-publish` shows the writer exactly what that
hides, because where the boundary falls needs a person's judgment. The painted length is not published, since
it is the number the grid exists to blur. The reason is published: only a person can supply it, and a redaction
without one is refused.

## Where things are

- **The writer's device** holds the age identity, the signing key, the keyring (padded-chunk digest → block hash,
  key and size, which is only a cache: `--identity` rebuilds it from the pile), and, once anything is withheld,
  the true text (`--text`). None of it is ever committed.
- **The journal's repository** holds `pile.yml`, `keys/pile.age.pub`, `keys/drop.signers`, each piece's
  `core.json` and `index.md`, and the sources. `pile.yml`'s `layout` says where the sources are:
  - `folded`: every source is a directory on the journal's own branch (`pile/<Piece>/text/`).
  - `branches`: every source is a branch of its own.

  An address is a (ref, path) pair either way, and the reader chooses the origin that serves it.
- **A build** runs `pile-splash` before Jekyll and renders the tree it writes. It is a pre-pass and needs no
  plugin. A site leaves a folded pile out of the build with `exclude: [journal/*/pile]`.

## A pile older than the pad field

Before data-pile wrote `pad` on its entries, a pile recorded `pad: 32` only on its revisions. In that case readers
here use the revision's value (`withPad`). This is safe, because unpadding is strict: a length prefix followed only
by zeros. A wrong pad fails loudly rather than producing text.
