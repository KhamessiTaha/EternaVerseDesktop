// src/preload.js - the only bridge between the shell and the game page.
//
// Deliberately tiny: the page runs sandboxed with no Node access. It exposes
// one read-only object so the web code can tell it's on desktop (the update
// check, the version shown in the main menu, offline play on the local
// profile; later Steam features) without the web build depending on Electron
// at all - in a browser it's undefined. Its one function is quit(), for the
// main menu's Quit to desktop.
const { contextBridge, ipcRenderer } = require("electron");

// Passed by main.js via webPreferences.additionalArguments.
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;

contextBridge.exposeInMainWorld("eternaverseDesktop", Object.freeze({
  platform: process.platform,
  electron: process.versions.electron,
  appVersion: arg("ev-app-version"),
  // The game talks to the bundled backend and its one local profile.
  offline: arg("ev-offline") === "1",
  // A smoke-test run: the game skips the launch intro.
  smoke: arg("ev-smoke") === "1",
  // Close the game (main.js handles "ev:quit" with app.quit()).
  quit: () => ipcRenderer.send("ev:quit"),
}));
