// tests/lockfile.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { toPublic, checkLockText } = require("../scripts/check-lockfile");

test("mirror tarball URLs map onto the public registry", () => {
  assert.equal(
    toPublic("http://nexus.example.com:8081/repository/npm-group/@electron/asar/-/asar-3.4.1.tgz"),
    "https://registry.npmjs.org/@electron/asar/-/asar-3.4.1.tgz",
  );
  assert.equal(
    toPublic("https://npm.example.org/glob/-/glob-7.2.3.tgz"),
    "https://registry.npmjs.org/glob/-/glob-7.2.3.tgz",
  );
  assert.equal(toPublic("https://registry.npmjs.org/a/-/a-1.0.0.tgz"), "https://registry.npmjs.org/a/-/a-1.0.0.tgz");
  assert.equal(toPublic("git+ssh://git@github.com/x/y.git"), null, "not a registry tarball");
});

test("checkLockText reports and rewrites only non-public entries", () => {
  const text = JSON.stringify({
    packages: {
      "node_modules/a": { resolved: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" },
      "node_modules/b": { resolved: "http://mirror.local/repository/npm/b/-/b-2.0.0.tgz" },
    },
  }, null, 2);
  const { offenders, fixed } = checkLockText(text);
  assert.deepEqual(offenders, ["http://mirror.local/repository/npm/b/-/b-2.0.0.tgz"]);
  assert.ok(fixed.includes('"resolved": "https://registry.npmjs.org/b/-/b-2.0.0.tgz"'));
  assert.ok(!fixed.includes("mirror.local"));
});

// The guard that matters: CI (and anyone cloning the repo) can install.
test("the committed lockfile uses only the public registry", () => {
  const text = fs.readFileSync(path.join(__dirname, "..", "package-lock.json"), "utf8");
  const { offenders } = checkLockText(text);
  assert.equal(offenders.length, 0, `private registry entries found - run npm run fix:lockfile (e.g. ${offenders[0]})`);
});
