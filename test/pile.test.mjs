// A journal's text in its own data pile: the grid, the mirror, and the three verbs end to end.
//
// The pure half (bin/pile-core.mjs) runs anywhere. The loop runs bin/pile-graduate, pile-publish and
// pile-splash against REAL data-pile (drop-pack seals, feed-open verifies and opens), real age and real
// ssh-keygen, on a two-piece journal made here. data-pile is found at $PILE_ENGINE, else a sibling checkout
// ../data-pile; without it the loop is reported as not run, never as passed.
// Run: node test/pile.test.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { grid, snap, pad, compose, splitFront, readPileYml, setPieces, withPad, GRID, PAD, WITHHELD } from "../bin/pile-core.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (n, c) => c ? pass++ : (fail++, console.log("  FAIL: " + n));
const enc = new TextEncoder();

const para = (seed, n) => Array.from({ length: n }, (_, i) => `Sentence ${seed}-${i} says something plain about the park, the meeting and the weather that day.`).join(" ");
const body = [para("a", 6), para("b", 3), "A short one.", para("c", 9)].join("\n\n") + "\n";

console.log("the grid");
const chunks = grid(body);
ok("loses no bytes", chunks.join("") === body);
ok("cuts at every paragraph break", body.split("\n\n").length - 1 <= chunks.filter((c) => c.endsWith("\n\n")).length);
ok("keeps chunks within MAX*2", chunks.every((c) => enc.encode(c).length <= GRID.max * 2));
const edited = body.replace("Sentence c-4 says", "Sentence c-4, written later on the bus, says");
const after = grid(edited), before = new Set(chunks);
ok("an edit disturbs only the chunks around it", after.filter((c) => !before.has(c)).length <= 3 && after.filter((c) => before.has(c)).length >= chunks.length - 3);
ok("is the same function everywhere (a known cut)", JSON.stringify(grid("x".repeat(10) + "\n\n" + "y".repeat(10)).map((c) => c.length)) === "[12,10]");

console.log("the snap, the pad, the mirror");
const at = enc.encode(body.slice(0, body.indexOf("A short one."))).length;
const [a, b] = snap(chunks, at, at + 5);
ok("a painted phrase snaps to at least two chunks", b - a + 1 >= 2);
ok("and covers what was painted", chunks.slice(a, b + 1).join("").includes("A short"));
const p = pad("hello");
ok("pad/v1 is a length prefix, the bytes, zeros to a multiple of 32", p.length === PAD && p[3] === 5 && p[4] === 104 && p[31] === 0);
const runs = [{ from: a, to: b, bytes: 96, ends: /\n\n$/.test(chunks[b]) ? "paragraph" : "inline" }];
const mirror = compose(chunks.map((c, i) => i >= a && i <= b ? null : c), runs);
ok("compose writes one tag per run", (mirror.match(/\{% include withheld\.html/g) || []).length === 1 && WITHHELD.test(mirror));
ok("the tag carries the run's outline", mirror.includes(`chunks=${b - a + 1} bytes=96`));
ok("the tag is the engine's include", existsSync(join(root, "_includes/withheld.html")));
let threw = false; try { compose([null, "x"], []); } catch { threw = true; }
ok("compose refuses a chunk that is neither shown nor withheld", threw);
ok("splitFront", splitFront("---\na: 1\n---\nbody").body === "body");
ok("withPad takes a revision's pad only when the entry has none", withPad({}, { pad: 32 }).pad === 32 && withPad({ pad: 16 }, { pad: 32 }).pad === 16);

console.log("pile.yml");
const yml = `# the owner's comment\nschema: core.pile/v1\nlayout: folded      # a comment\nage_recipient: "age1x"\nsigner: "SHA256:abc"\nsources:\n  text: "pile/<Piece>/text"\ngrid: { min: 48, avg: 128, max: 384 }\npad: 32\npieces:\n  - "B"\n  - "A's"\n`;
const y = readPileYml(yml);
ok("reads its fields", y.layout === "folded" && y.signer === "SHA256:abc" && y.text === "pile/<Piece>/text" && y.pad === 32 && y.pieces.join() === "B,A's");
ok("an older file without layout reads as branches", readPileYml("refs:\n  text: \"pile/<Piece>/text\"\n").layout === "branches");
ok("setPieces touches only the list", setPieces(yml, ["A's", "B", "C"]).startsWith(yml.split("pieces:")[0]) && setPieces(yml, ["B", "A's"]) === yml);

// ---- the loop -------------------------------------------------------------------------------------------
const engine = process.env.PILE_ENGINE || join(root, "..", "data-pile");
const tools = ["age", "age-keygen", "ssh-keygen", "jq", "openssl", "git"].filter((t) => spawnSync("sh", ["-c", `command -v ${t}`]).status !== 0);
const dropHelp = existsSync(join(engine, "bin/drop-pack")) ? readFileSync(join(engine, "bin/drop-pack"), "utf8") : "";
if (!dropHelp.includes("--name-by-hash") || tools.length) {
  console.log(`\nthe loop: NOT RUN (${tools.length ? "missing " + tools.join(", ") : "no data-pile with --name-by-hash at " + engine}; set PILE_ENGINE)`);
} else {
  console.log("graduate, publish, splash: end to end on real data-pile");
  const w = mkdtempSync(join(tmpdir(), "pile-test-"));
  const env = { ...process.env, PILE_ENGINE: engine };
  const run = (tool, args, expectFail = false) => {
    const r = spawnSync("node", [join(root, "bin", tool), ...args], { env, encoding: "utf8" });
    if (!expectFail && r.status !== 0) console.log(`  ${tool} exited ${r.status}: ${r.stderr}`);
    return { status: r.status, out: r.status === 0 && r.stdout.trim().startsWith("{") ? JSON.parse(r.stdout) : null, err: r.stderr };
  };
  try {
    const site = join(w, "site"), dev = join(w, "device");
    mkdirSync(join(site, "keys"), { recursive: true }); mkdirSync(dev);
    execFileSync("age-keygen", ["-o", join(dev, "id.txt")], { stdio: "ignore" });
    const recipient = execFileSync("age-keygen", ["-y", join(dev, "id.txt")]).toString().trim();
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(dev, "sign")]);
    const pub = readFileSync(join(dev, "sign.pub"), "utf8").trim().split(/\s+/).slice(0, 2).join(" ");
    const fpr = execFileSync("ssh-keygen", ["-lf", join(dev, "sign.pub")]).toString().split(" ")[1];
    writeFileSync(join(site, "keys/pile.age.pub"), recipient + "\n");
    writeFileSync(join(site, "keys/drop.signers"), `drop ${pub}\n`);
    writeFileSync(join(site, "pile.yml"), `# a test journal\nschema: core.pile/v1\nlayout: folded\nage_recipient: "${recipient}"\nsigner: "${fpr}"\nsources:\n  text: "pile/<Piece>/text"\ngrid: { min: 48, avg: 128, max: 384 }\npad: 32\npieces:\n`);
    const front = "---\ntitle: \"A piece\"\n---\n";
    for (const [name, text] of [["Park", body], ["Short", "One line, and nothing else to it at all, really.\n"]]) {
      mkdirSync(join(site, name)); writeFileSync(join(site, name, "index.md"), front + text);
    }
    mkdirSync(join(site, "Ejected")); writeFileSync(join(site, "Ejected/index.md"), "x"); writeFileSync(join(site, "Ejected/.git"), "gitdir: elsewhere\n");
    const kr = join(dev, "keyring.json"), grad = ["--site", site, "--keyring", kr, "--sign", join(dev, "sign"), "--identity", join(dev, "id.txt")];

    let g = run("pile-graduate.mjs", grad);
    ok("graduate seals every chunk once", g.out && g.out.pieces === 2 && g.out.new_blocks > 0 && g.out.changed.length === 2);
    ok("graduate skips an ejected piece", !existsSync(join(site, "pile/Ejected")));
    const inbox = readdirSync(join(site, "pile/Park/text/inbox"));
    ok("blocks are named by their own hash", inbox.filter((f) => /^[0-9a-f]{64}\.enc$/.test(f)).length > 0 && !inbox.some((f) => /^\d+\.enc$/.test(f)));
    const man = JSON.parse(readFileSync(join(site, "pile/Park/text/inbox/manifest.json"), "utf8"));
    ok("entries carry pad: 32, signed", man.entries.every((e) => e.pad === 32) && man.head.sig);

    g = run("pile-graduate.mjs", grad);
    ok("graduating the same text again changes nothing", g.out && g.out.new_blocks === 0 && g.out.unchanged === 2);

    let pub1 = run("pile-publish.mjs", ["--site", site, "--keyring", kr]);
    ok("publish writes core.json and the pieces list", pub1.out && pub1.out.written.includes("Park/core.json") && pub1.out.written.includes("pile.yml"));
    ok("pile.yml keeps the owner's lines", readFileSync(join(site, "pile.yml"), "utf8").startsWith("# a test journal\n") && readPileYml(readFileSync(join(site, "pile.yml"), "utf8")).pieces.join() === "Park,Short");
    pub1 = run("pile-publish.mjs", ["--site", site, "--keyring", kr]);
    ok("publishing again writes nothing", pub1.out && pub1.out.written.length === 0);

    const out1 = join(w, "out1");
    let s = run("pile-splash.mjs", ["--origin", "dir:" + site, "--out", out1, "--signer", fpr]);
    ok("splash verifies every piece from a checkout", s.out && s.out.verified === 2 && Object.keys(s.out.errors).length === 0);
    ok("and rebuilds each piece byte for byte", readFileSync(join(out1, "tree/Park/index.md"), "utf8") === front + body);
    ok("and says the site's copy is the pile's", s.out && s.out.site_mismatch.length === 0);

    // an edit: graduate seals only what changed; publish refuses the edit until it has graduated
    writeFileSync(join(site, "Park/index.md"), front + edited);
    const refused = run("pile-publish.mjs", ["--site", site, "--keyring", kr], true);
    ok("publish refuses text edited since it graduated", refused.status !== 0 && /graduate first/.test(refused.err));
    g = run("pile-graduate.mjs", grad);
    const total = grid(edited).length;
    ok("an edit seals a few new blocks, not the piece", g.out && g.out.new_blocks > 0 && g.out.new_blocks <= 3 && g.out.blocks === total + 1);
    ok("and writes a new revision", existsSync(join(site, "pile/Park/text/revisions/0001.json")));

    // a withholding: the true text moves to the writer's device; the site gets the mirror
    const truth = join(dev, "text");
    for (const n of ["Park", "Short"]) { mkdirSync(join(truth, n), { recursive: true }); copyFileSync(join(site, n, "index.md"), join(truth, n, "index.md")); }
    const noWhy = run("pile-publish.mjs", ["--site", site, "--text", truth, "--keyring", kr, "--withhold", "Park|A short one.|"], true);
    ok("a redaction without a reason is refused", noWhy.status !== 0 && /reason/.test(noWhy.err));
    const wh = run("pile-publish.mjs", ["--site", site, "--text", truth, "--keyring", kr, "--withhold", "Park|A short one.|names a neighbour who asked not to be named"]);
    ok("withholding reports what the grid makes you hide", wh.out && wh.out.decisions.length === 1 && wh.out.decisions[0].withheld_chunks >= 2 && wh.out.decisions[0].what_you_hide.includes("A short one."));
    const siteText = readFileSync(join(site, "Park/index.md"), "utf8");
    ok("the site's index.md becomes the mirror", WITHHELD.test(siteText) && !siteText.includes("A short one."));
    const core = JSON.parse(readFileSync(join(site, "Park/core.json"), "utf8"));
    ok("core.json publishes the reason and not the painted length", core.text.withheld[0].why.startsWith("names a neighbour") && !("painted_bytes" in core.text.withheld[0]));
    const fromMirror = run("pile-graduate.mjs", grad, true);
    ok("graduating from the mirror is refused", fromMirror.status !== 0 && /mirror/.test(fromMirror.err));

    const out2 = join(w, "out2");
    s = run("pile-splash.mjs", ["--origin", "dir:" + site, "--out", out2]);
    ok("splash rebuilds the mirror from the pile, run checked against real ciphertext", s.out && s.out.verified === 2 && s.out.withheld.join() === "Park" && readFileSync(join(out2, "tree/Park/index.md"), "utf8") === siteText);

    // the same journal over git, every source a directory on one commit
    execFileSync("git", ["init", "-q", "-b", "main", site]);
    execFileSync("git", ["-C", site, "add", "-A"]);
    execFileSync("git", ["-C", site, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "t"]);
    s = run("pile-splash.mjs", ["--origin", "git:" + join(site, ".git"), "--out", join(w, "out3")]);
    ok("splash reads the same from a git origin", s.out && s.out.verified === 2 && readFileSync(join(w, "out3/tree/Park/index.md"), "utf8") === siteText);

    // the keyring is a cache: the identity rebuilds it from the pile
    const kr2 = join(dev, "kr2.json");
    g = run("pile-graduate.mjs", ["--site", site, "--text", truth, "--keyring", kr2, "--sign", join(dev, "sign"), "--identity", join(dev, "id.txt")]);
    const k1 = JSON.parse(readFileSync(kr, "utf8")), k2 = JSON.parse(readFileSync(kr2, "utf8"));
    ok("a lost keyring is rebuilt from the pile, with nothing re-sealed", g.out && g.out.new_blocks === 0 && JSON.stringify(Object.keys(k2["pile/Park/text"]).sort()) === JSON.stringify(Object.keys(k1["pile/Park/text"]).sort()));

    // what a reader must refuse
    const pinned = run("pile-splash.mjs", ["--origin", "dir:" + site, "--out", join(w, "o4"), "--signer", "SHA256:someone-else"], true);
    ok("splash refuses a signer you did not pin", pinned.status !== 0 && /not the one you pinned/.test(pinned.err));
    const rev = JSON.parse(readFileSync(join(site, "pile/Park/text/revisions/0001.json"), "utf8"));
    const victim = join(site, "pile/Park/text/inbox", rev.blocks[0].slice(7) + ".enc");
    const bytes = readFileSync(victim); bytes[0] ^= 1; writeFileSync(victim, bytes);
    const t = spawnSync("node", [join(root, "bin/pile-splash.mjs"), "--origin", "dir:" + site, "--out", join(w, "o5")], { env, encoding: "utf8" });
    const rep = JSON.parse(readFileSync(join(w, "o5/report.json"), "utf8"));
    ok("splash refuses a tampered block, and exits non-zero", t.status === 1 && /tampered/.test(rep.pieces.Park.error) && !rep.pieces.Short.error);
  } finally { rmSync(w, { recursive: true, force: true }); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
