// tests/resolve.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { resolveAppFile } = require("../src/resolve");

const APP = path.resolve("/fake/app");
const files = new Set([
  path.join(APP, "index.html"),
  path.join(APP, "favicon.svg"),
  path.join(APP, "assets", "index-abc.js"),
  path.join(APP, "assets", "objects", "nebula-1.jpg"),
]);
const exists = (p) => files.has(p);
const r = (url) => resolveAppFile(APP, url, exists);

test("real files are served as-is", () => {
  assert.equal(r("app://eternaverse/assets/index-abc.js"), path.join(APP, "assets", "index-abc.js"));
  assert.equal(r("app://eternaverse/assets/objects/nebula-1.jpg"), path.join(APP, "assets", "objects", "nebula-1.jpg"));
  assert.equal(r("app://eternaverse/favicon.svg?v=2"), path.join(APP, "favicon.svg"));
});

test("routes fall back to index.html (the SPA rewrite)", () => {
  for (const route of ["/", "/dashboard", "/universe/66f0c1", "/login/"]) {
    assert.equal(r(`app://eternaverse${route}`), path.join(APP, "index.html"), route);
  }
});

test("a missing asset is a 404, not index.html", () => {
  assert.equal(r("app://eternaverse/assets/missing.js"), null);
  assert.equal(r("app://eternaverse/assets/objects/nope.png"), null);
});

test("nothing outside the app folder is reachable", () => {
  assert.equal(r("app://eternaverse/../secret.txt"), null);
  // Direct check of the guard itself, below URL parsing.
  assert.equal(resolveAppFile(APP, "app://eternaverse/x", () => true) !== null, true);
  assert.equal(resolveAppFile(APP, "app://eternaverse/..%5C..%5Csecret.js", () => true), null);
  // URL parsing normalises plain ../; encoded traversal must be refused too.
  assert.equal(r("app://eternaverse/%2e%2e/%2e%2e/windows/win.ini"), null);
  assert.equal(r("app://eternaverse/assets/..%2f..%2f..%2fsecret.js"), null);
  assert.equal(r("not a url"), null);
});
