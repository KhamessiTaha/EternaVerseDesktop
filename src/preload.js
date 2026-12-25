// src/preload.js - the only bridge between the shell and the game page.
//
// Deliberately tiny: the page runs sandboxed with no Node access. It exposes
// one read-only flag object so the web code can tell it's on desktop (for
// later: hide "play in browser" links, Steam features, offline mode) without
// the web build depending on Electron at all - in a browser it's undefined.
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("eternaverseDesktop", Object.freeze({
  platform: process.platform,
  electron: process.versions.electron,
}));
