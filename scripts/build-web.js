// scripts/build-web.js - build the game from the sibling web repo into ./app.
//
// This is the whole sync story: the desktop app never has its own copy of the
// game. Rebuild here and it picks up whatever EternaVerseApp currently is.
//
// The API address is baked in at build time (Vite's VITE_API_URL). It
// defaults to the live backend - the web repo's own .env usually points at
// localhost for development, and a shipped desktop build must never do that.
// Override for testing:  EV_API_URL=http://localhost:3000/api npm run build:web
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const LIVE_API = "https://eternaverseapp.vercel.app/api";
const webDir = path.resolve(__dirname, "..", process.env.EV_WEB_DIR || "../EternaVerseApp");
const outDir = path.resolve(__dirname, "..", "app");
const apiUrl = process.env.EV_API_URL || LIVE_API;
// The game release being bundled (CI passes the tag it checked out). Stamped
// in as the game's version; without it the web build works it out from git.
const rawGameVersion = (process.env.EV_GAME_VERSION || "").trim();
const gameVersion = /^v?\d+\.\d+\.\d+$/.test(rawGameVersion) ? rawGameVersion : null;

if (!fs.existsSync(path.join(webDir, "package.json"))) {
  console.error(`Web repo not found at ${webDir} (set EV_WEB_DIR to its path).`);
  process.exit(1);
}

console.log(`Building the web game in ${webDir}\n  API: ${apiUrl}\n  Game version: ${gameVersion ?? "(from git)"}`);
// Variables already in the environment take priority over .env files in
// Vite, so this wins over the web repo's local VITE_API_URL.
const res = spawnSync("npm", ["run", "build"], {
  cwd: webDir,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, VITE_API_URL: apiUrl, ...(gameVersion ? { VITE_APP_VERSION: gameVersion } : {}) },
});
if (res.status !== 0) {
  console.error("Web build failed.");
  process.exit(res.status || 1);
}

const dist = path.join(webDir, "dist");
fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(dist, outDir, { recursive: true });

// Guard against the one mistake that would ship a broken game: a build that
// still talks to a developer's machine.
const js = fs.readdirSync(path.join(outDir, "assets")).filter((f) => f.endsWith(".js"));
const leaked = js.some((f) => fs.readFileSync(path.join(outDir, "assets", f), "utf8").includes("localhost:3000"));
if (leaked && !process.env.EV_API_URL) {
  console.error("The build still points at localhost:3000 - refusing to package it.");
  process.exit(1);
}
console.log(`Copied ${dist} -> ${outDir}`);
