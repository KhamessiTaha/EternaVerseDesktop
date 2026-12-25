// scripts/build-server.js - bundle the game's backend into ./server.
//
// The desktop edition plays offline: the same Express app the website talks
// to runs inside the shell, saving to files on the player's PC (see the
// backend's local/ folder). Like the game itself, it is never copied into
// this repo by hand - this script takes it from the sibling
// EternaVerseApp_Backend repo (EV_SERVER_DIR overrides) and installs its
// production dependencies, so every backend release ships by rebuilding.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const srcDir = path.resolve(__dirname, "..", process.env.EV_SERVER_DIR || "../EternaVerseApp_Backend");
const outDir = path.resolve(__dirname, "..", "server");

// Runtime code only: no tests, ML notebooks, env files or Vercel config.
const COPY = ["api", "local", "middleware", "models", "routes", "utils", "package.json", "package-lock.json"];

for (const required of ["package.json", "package-lock.json", path.join("local", "server.js")]) {
  if (!fs.existsSync(path.join(srcDir, required))) {
    console.error(`Backend not found (missing ${required}) at ${srcDir} - set EV_SERVER_DIR to its path.`);
    console.error("Offline mode needs a backend release that includes local/server.js.");
    process.exit(1);
  }
}

console.log(`Bundling the backend from ${srcDir}`);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const entry of COPY) {
  const from = path.join(srcDir, entry);
  if (!fs.existsSync(from)) continue;
  fs.cpSync(from, path.join(outDir, entry), { recursive: true });
}

// One command string: npm is npm.cmd on Windows, which needs a shell, and
// Node deprecates passing an args array alongside `shell`.
const res = spawnSync("npm ci --omit=dev --no-audit --no-fund", {
  cwd: outDir,
  stdio: "inherit",
  shell: true,
});
if (res.status !== 0) {
  console.error("Installing the backend's dependencies failed.");
  process.exit(res.status || 1);
}

// Fail here, not on a player's machine, if the bundle can't even load.
const check = spawnSync(process.execPath, ["-e", "require('./local/server.js')"], { cwd: outDir, stdio: "inherit" });
if (check.status !== 0) {
  console.error("The bundled backend does not load.");
  process.exit(check.status || 1);
}
console.log(`Backend ready in ${outDir}`);
