// scripts/smoke.js - launch the app hidden and confirm the game renders.
// Runs the unpacked build if one exists (release/win-unpacked), else the
// development shell (`electron .`). Exit code is the verdict.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const packaged = path.join(root, "release", "win-unpacked", "EternaVerse.exe");
const useExe = fs.existsSync(packaged) && !process.argv.includes("--dev");
const cmd = useExe ? packaged : require("electron");
const args = useExe ? ["--smoke-test"] : [".", "--smoke-test"];

console.log(`Smoke test: ${useExe ? packaged : "electron ."}`);
const res = spawnSync(cmd, args, { cwd: root, encoding: "utf8", timeout: 60000 });
if (res.error) console.error(`Could not launch: ${res.error.message}`);
process.stdout.write(res.stdout || "");
process.stderr.write(res.stderr || "");
const ok = res.status === 0 && /SMOKE OK/.test(res.stdout || "");
console.log(ok ? "PASS" : `FAIL (exit ${res.status})`);
process.exit(ok ? 0 : 1);
