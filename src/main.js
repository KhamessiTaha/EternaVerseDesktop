// src/main.js - EternaVerse desktop shell (Electron main process).
//
// This repo contains NO game code. The game is the web app in the sibling
// EternaVerseApp repo; scripts/build-web.js builds it and copies the result
// into ./app, and this shell serves it. One game, two targets: every feature
// built for the browser ships to desktop by rebuilding, never by porting.
//
// The game is served from a custom origin, app://eternaverse/, instead of
// file://. Under file:// the browser router breaks (every route is a file
// path), localStorage is shared by every local file, and absolute asset
// paths (/assets/...) point at the drive root. On a real origin the web build
// runs unchanged.
//
// The desktop edition plays OFFLINE: the game's own backend (bundled into
// ./server by scripts/build-server.js) runs in this process on loopback and
// saves to <userData>/saves. The game calls app://eternaverse/api/..., which
// the protocol handler forwards to it - see src/apiProxy.js.
const { app, BrowserWindow, Menu, protocol, net, shell, screen, dialog, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { resolveAppFile } = require("./resolve");
const { apiTarget, forward } = require("./apiProxy");

const SCHEME = "app";
const HOST = "eternaverse";
const ORIGIN = `${SCHEME}://${HOST}`;
const APP_DIR = path.join(__dirname, "..", "app");
// Outside the asar (electron-builder extraResources): it has its own
// node_modules, which is simplest to ship as plain files.
const SERVER_DIR = app.isPackaged
  ? path.join(process.resourcesPath, "server")
  : path.join(__dirname, "..", "server");
const SMOKE = process.argv.includes("--smoke-test");

// A smoke run gets a throwaway profile - its own saves, localStorage and
// window state - so it can never touch (or be confused by) a real player's.
if (SMOKE) app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "eternaverse-smoke-")));

// Must run before `ready`. `standard` makes it behave like http(s) for
// relative URLs and storage; `secure` lets it use APIs that need a secure
// context; fetch/CORS so the game can call its API from it.
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

// One copy of the game at a time: a second launch focuses the first.
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
}

// ------------------------------------------------------------ window state

const statePath = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    // Only restore a position that is still on a connected display.
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      s.x >= a.x - 50 && s.y >= a.y - 50 && s.x < a.x + a.width && s.y < a.y + a.height);
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized, fullscreen: s.fullscreen };
  } catch {
    return { width: 1600, height: 900, maximized: true };
  }
}

function saveWindowState(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(statePath(), JSON.stringify({
      ...b, maximized: win.isMaximized(), fullscreen: win.isFullScreen(),
    }));
  } catch { /* not worth failing a quit over */ }
}

// ------------------------------------------------------------ window

let mainWindow = null;

function createWindow() {
  const state = loadWindowState();
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width || 1600,
    height: state.height || 900,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    backgroundColor: "#070912",
    title: "EternaVerse",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      // The sandboxed preload can't ask `app` anything; hand it the desktop
      // release version (for the update check) and tell the game it is
      // playing on the local backend.
      additionalArguments: [`--ev-app-version=${app.getVersion()}`, "--ev-offline=1", ...(SMOKE ? ["--ev-smoke=1"] : [])],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // A game's music and SFX shouldn't wait for a click the way a web
      // page's must.
      autoplayPolicy: "no-user-gesture-required",
      // The smoke test never shows its window; a hidden page that is
      // throttled never ticks animation frames, so the game loop would stall.
      backgroundThrottling: !SMOKE,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;

  win.once("ready-to-show", () => {
    if (state.maximized) win.maximize();
    if (state.fullscreen) win.setFullScreen(true);
    if (!SMOKE) win.show();
  });
  win.on("close", () => saveWindowState(win));
  win.on("closed", () => { mainWindow = null; });

  // Links that leave the game (docs, socials, a store page) open in the
  // player's real browser - never inside the game window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(ORIGIN)) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });

  // F11 toggles fullscreen (ESC belongs to the game's own menu).
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    } else if (!app.isPackaged && input.control && input.shift && input.key.toLowerCase() === "i") {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  win.loadURL(`${ORIGIN}/`);
  return win;
}

// ------------------------------------------------------------ smoke test
//
// `npm run smoke` launches the real app hidden and plays it as far as the
// first frames of a universe:
//   1. the game signs into its local profile and shows the main menu with no
//      error on the page, which proves the packaged files, the protocol, the
//      router, the bundled backend, the API proxy and the save folder all
//      work, and that the shell offers the menu its quit();
//   2. it creates a universe through the API and opens it, then waits for the
//      in-game HUD, which only appears once the universe scene has been built
//      and its update loop has run - with no uncaught error on the page.
// It prints what it found and exits non-zero on failure. It runs on a
// throwaway profile (see SMOKE above).
function runSmokeTest(win) {
  const fail = (why) => { console.error(`SMOKE FAIL: ${why}`); app.exit(1); };
  const timer = setTimeout(() => fail("timed out before the game was playable"), 50000);
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  const page = (js) => win.webContents.executeJavaScript(js);
  win.webContents.on("did-fail-load", (_e, code, desc, url) => fail(`load failed ${code} ${desc} ${url}`));
  win.webContents.once("did-finish-load", async () => {
    try {
      // Record anything the page throws from here on.
      await page(`(() => {
        window.__smokeErrors = [];
        const note = (m) => window.__smokeErrors.push(String(m).slice(0, 300));
        window.addEventListener('error', (e) => note(e.error?.stack || e.message));
        window.addEventListener('unhandledrejection', (e) => note(e.reason?.stack || e.reason));
      })()`);

      let dash = null;
      for (let i = 0; i < 120 && !dash?.universeId; i++) {
        if (i) await wait(250);
        dash = await page(`(async () => {
          const token = localStorage.getItem('token');
          let api = null;
          let created = null;
          let universeId = null;
          if (token) {
            const auth = { Authorization: 'Bearer ' + token };
            api = (await fetch('/api/universe', { headers: auth })).status;
            // A write with a body, through the same proxy the game uses.
            if (api === 200 && location.pathname === '/menu' && document.querySelector('[data-menu]')) {
              const res = await fetch('/api/universe', {
                method: 'POST',
                headers: { ...auth, 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Smoke Test', difficulty: 'Beginner' }),
              });
              created = res.status;
              if (created === 201) universeId = (await res.json()).universe?._id ?? null;
            }
          }
          return {
            rendered: document.getElementById('root')?.children.length || 0,
            path: location.pathname,
            title: document.title,
            desktop: !!window.eternaverseDesktop,
            offline: !!window.eternaverseDesktop?.offline,
            appVersion: window.eternaverseDesktop?.appVersion ?? null,
            api,
            created,
            universeId,
            intro: !!document.querySelector('[data-intro]'),
            menu: document.querySelector('[data-menu]')?.getAttribute('data-menu-state') ?? null,
            quit: typeof window.eternaverseDesktop?.quit === 'function',
            errors: window.__smokeErrors,
          };
        })()`);
      }
      if (!dash?.universeId) return fail(`never reached the main menu: ${JSON.stringify(dash)}`);
      if (dash.intro) return fail("the launch intro played in a smoke run");
      if (dash.errors?.length) return fail(`the main menu threw: ${JSON.stringify(dash)}`);
      if (!dash.quit) return fail("the shell gave the page no quit()");
      console.log(`SMOKE menu: ${JSON.stringify(dash)}`);

      // Open the universe the way a link inside the game would.
      await page(`(() => {
        history.pushState({}, '', '/gameplay/${dash.universeId}');
        dispatchEvent(new PopStateEvent('popstate'));
      })()`);

      let play = null;
      for (let i = 0; i < 120; i++) {
        await wait(250);
        play = await page(`({
          path: location.pathname,
          rendered: document.getElementById('root')?.children.length || 0,
          canvas: !!document.querySelector('#phaser-container canvas'),
          // The telemetry bar's hook; the old "Pos" label covers builds of
          // the web app from before the Spectral lines rework.
          hud: !!document.querySelector('[data-hud="telemetry"]')
            || [...document.querySelectorAll('span')].some((s) => s.textContent === 'Pos'),
          errors: window.__smokeErrors,
        })`);
        if (play.errors.length) return fail(`the game threw: ${JSON.stringify(play)}`);
        if (play.rendered > 0 && play.canvas && play.hud) {
          clearTimeout(timer);
          console.log(`SMOKE OK: ${JSON.stringify({ ...dash, game: play })}`);
          app.exit(0);
          return;
        }
      }
      fail(`the universe never came to life: ${JSON.stringify(play)}`);
    } catch (err) {
      fail(err.message);
    }
  });
}

// ------------------------------------------------------------ local backend

let backend = null;

async function startBackend() {
  const entry = path.join(SERVER_DIR, "local", "server.js");
  if (!fs.existsSync(entry)) {
    throw new Error(`The game server is missing (${entry}). Run \`npm run build:server\`.`);
  }
  const { startLocalServer, LOCAL_KEY_HEADER } = require(entry);
  const dataDir = path.join(app.getPath("userData"), "saves");
  // Unpackaged (`npx electron .`) the Warden is an admin: the DevPanel on K.
  // A packaged build, and so every player's, never is.
  const server = await startLocalServer({ dataDir, admin: !app.isPackaged });
  return { ...server, keyHeader: LOCAL_KEY_HEADER, dataDir };
}

// ------------------------------------------------------------ lifecycle

app.whenReady().then(async () => {
  try {
    backend = await startBackend();
  } catch (err) {
    if (SMOKE) {
      console.error(`SMOKE FAIL: backend did not start: ${err.stack || err.message}`);
    } else {
      dialog.showErrorBox("EternaVerse could not start", `The local game server failed to start.\n\n${err.message}`);
    }
    app.exit(1);
    return;
  }

  protocol.handle(SCHEME, (request) => {
    const target = apiTarget(request.url, backend.port);
    if (target) return forward(request, target, { [backend.keyHeader]: backend.accessKey });

    const file = resolveAppFile(APP_DIR, request.url, fs.existsSync);
    if (!file) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // No File/Edit/View menu bar: this is a game window, not a document.
  Menu.setApplicationMenu(null);

  if (!fs.existsSync(path.join(APP_DIR, "index.html"))) {
    console.error("No web build in ./app - run `npm run build:web` first.");
    app.exit(1);
    return;
  }

  const win = createWindow();
  if (SMOKE) runSmokeTest(win);

  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
});

app.on("window-all-closed", () => app.quit());

// The main menu's Quit to desktop (preload.js quit()). Only our own window
// can send it; the backend closes through will-quit below.
ipcMain.on("ev:quit", (e) => {
  if (mainWindow && e.sender !== mainWindow.webContents) return;
  app.quit();
});

// Saves are written synchronously as they happen, so there is nothing to
// flush - just stop listening.
app.on("will-quit", () => { backend?.close(); });
