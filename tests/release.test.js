// tests/release.test.js - the shared release script (.github/scripts/release.cjs).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const os = require("node:os");
const { parseCommit, planRelease, renderNotes, bump } = require("../.github/scripts/release.cjs");

const c = (subject, body = "", sha = "a".repeat(40)) => parseCommit({ sha, subject, body });

test("parses conventional subjects, scopes and breaking markers", () => {
  assert.deepEqual(
    (({ type, scope, breaking, description }) => ({ type, scope, breaking, description }))(c("feat(map): leads on the rim")),
    { type: "feat", scope: "map", breaking: false, description: "leads on the rim" },
  );
  assert.equal(c("fix!: drop the old save format").breaking, true);
  assert.equal(c("feat: x", "BREAKING CHANGE: saves reset").breaking, true);
  assert.equal(c("Merge branch 'main'").type, null);
  assert.equal(c("chore: x", "Release-As: 1.0.0").releaseAs, "1.0.0");
});

test("bump rules, with breaking changes kept minor before 1.0", () => {
  assert.deepEqual(bump([0, 3, 2], "major"), [0, 4, 0]);
  assert.deepEqual(bump([1, 3, 2], "major"), [2, 0, 0]);
  assert.deepEqual(bump([1, 3, 2], "minor"), [1, 4, 0]);
  assert.deepEqual(bump([1, 3, 2], "patch"), [1, 3, 3]);
});

test("the biggest commit wins; chores alone release nothing", () => {
  const plan = (subjects, extra) => planRelease({ lastTag: "v1.2.3", baseline: "1.0.0", commits: subjects.map((s) => c(s)), extraBump: extra });
  assert.deepEqual(plan(["fix: a", "feat: b", "chore: c"]), { release: true, version: "1.3.0", level: "minor" });
  assert.deepEqual(plan(["fix: a", "docs: b"]), { release: true, version: "1.2.4", level: "patch" });
  assert.equal(plan(["chore: a", "ci: b", "docs: c", "Merge x"]).release, false);
  assert.equal(plan([]).release, false);
  assert.deepEqual(plan(["feat!: c"]), { release: true, version: "2.0.0", level: "major" });
});

test("an outside bump (a game release) releases even with no commits of its own", () => {
  assert.deepEqual(planRelease({ lastTag: "v0.4.1", commits: [], extraBump: "minor" }), { release: true, version: "0.5.0", level: "minor" });
  assert.deepEqual(planRelease({ lastTag: "v0.4.1", commits: [c("feat: a")], extraBump: "patch" }), { release: true, version: "0.5.0", level: "minor" });
});

test("first release: package.json version if real, else 0.1.0", () => {
  assert.equal(planRelease({ lastTag: null, baseline: "0.0.0", commits: [c("feat: a")] }).version, "0.1.0");
  assert.equal(planRelease({ lastTag: null, baseline: "0.1.0", commits: [] }).version, "0.1.0");
  assert.equal(planRelease({ lastTag: null, baseline: "1.0.0", commits: [] }).version, "1.0.0");
  assert.equal(planRelease({ lastTag: null, baseline: "garbage", commits: [] }).version, "0.1.0");
});

test("Release-As forces a version, but never backwards", () => {
  assert.deepEqual(planRelease({ lastTag: "v0.9.3", commits: [c("chore: launch", "Release-As: 1.0.0")] }).version, "1.0.0");
  assert.deepEqual(planRelease({ lastTag: "v2.0.0", commits: [c("fix: a", "Release-As: 1.0.0")] }).version, "2.0.1");
});

test("notes group features and fixes, link commits and the compare view", () => {
  const notes = renderNotes({
    version: "1.3.0",
    lastTag: "v1.2.3",
    repoUrl: "https://github.com/o/r",
    commits: [c("feat(hunt): rumours", "", "1234567890".repeat(4)), c("fix: toast overlap", "", "abcdef0123".repeat(4)), c("chore: deps")],
    extraLines: ["Bundles **EternaVerseApp v0.4.0**."],
  });
  assert.match(notes, /^Bundles \*\*EternaVerseApp v0\.4\.0\*\*\./);
  assert.match(notes, /### Features\n\n- \*\*hunt:\*\* rumours \(\[`1234567`\]\(https:\/\/github\.com\/o\/r\/commit\/1234567890/);
  assert.match(notes, /### Fixes\n\n- toast overlap/);
  assert.doesNotMatch(notes, /deps/);
  assert.match(notes, /compare\/v1\.2\.3\.\.\.v1\.3\.0/);
  assert.match(renderNotes({ version: "0.1.0", lastTag: null, commits: [c("feat: a")] }), /First tagged release \(1 commits/);
});

// End to end against a real throwaway git repo: tags, ranges, GITHUB_OUTPUT.
test("plan reads real git history and writes the workflow outputs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rel-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  g("init", "-q", "-b", "main");
  g("config", "user.email", "ci@example.com");
  g("config", "user.name", "ci");
  g("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "0.0.0" }));
  g("add", ".");
  g("commit", "-q", "-m", "feat: first");
  g("tag", "v0.1.0");
  g("commit", "-q", "--allow-empty", "-m", "fix: second");
  g("commit", "-q", "--allow-empty", "-m", "feat(map): third");

  const out = path.join(dir, "out.txt");
  execFileSync(process.execPath, [path.join(__dirname, "..", ".github", "scripts", "release.cjs"), "plan"], {
    cwd: dir,
    env: { ...process.env, GITHUB_OUTPUT: out, RUNNER_TEMP: dir, GITHUB_SERVER_URL: "", GITHUB_REPOSITORY: "" },
  });
  const vars = Object.fromEntries(fs.readFileSync(out, "utf8").trim().split("\n").map((l) => l.split("=")));
  assert.equal(vars.release, "true");
  assert.equal(vars.tag, "v0.2.0");
  assert.equal(vars.bump, "minor");
  const notes = fs.readFileSync(vars.notes_file, "utf8");
  assert.match(notes, /\*\*map:\*\* third/);
  assert.match(notes, /second/);
  assert.doesNotMatch(notes, /first/, "commits before the last tag are not repeated");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("several tags on one commit: the highest version is the last release", () => {
  // Game/backend releases re-tag the same desktop commit, so tags pile up.
  // The real history: v0.3.0 + v0.4.0 on one commit, v0.3.1 + v0.3.2 on the next.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rel-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  g("init", "-q", "-b", "main");
  g("config", "user.email", "ci@example.com");
  g("config", "user.name", "ci");
  g("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "0.0.0" }));
  g("add", ".");
  g("commit", "-q", "-m", "feat: offline");
  g("tag", "v0.3.0");
  g("tag", "v0.4.0");
  g("commit", "-q", "--allow-empty", "-m", "test: smoke");
  g("tag", "v0.3.1");
  g("tag", "v0.3.2");
  g("tag", "v0.10.0-rc");

  const out = path.join(dir, "out.txt");
  execFileSync(process.execPath, [path.join(__dirname, "..", ".github", "scripts", "release.cjs"), "plan", "--extra-bump", "minor"], {
    cwd: dir,
    env: { ...process.env, GITHUB_OUTPUT: out, RUNNER_TEMP: dir, GITHUB_SERVER_URL: "", GITHUB_REPOSITORY: "" },
  });
  const vars = Object.fromEntries(fs.readFileSync(out, "utf8").trim().split("\n").map((l) => l.split("=")));
  assert.equal(vars.tag, "v0.5.0", "never re-plans an existing version");
  fs.rmSync(dir, { recursive: true, force: true });
});
