# EternaVerse Desktop

The Windows desktop edition of EternaVerse: an Electron shell around the web
game, plus an installer.

**This repo has no game code.** The game lives in the sibling `EternaVerseApp`
repo and its backend in `EternaVerseApp_Backend`. `npm run build:web` builds
the game into `app/`, `npm run build:server` bundles the backend into
`server/`, and this shell runs both. To bring desktop up to date with the
browser version, rebuild here. Nothing gets ported or copied by hand.

**It plays offline.** The backend runs inside the app on the player's PC and
saves to `%APPDATA%\EternaVerse\saves`. There's one local profile, no login,
and nothing depends on the internet or the database server. Website accounts
don't carry over.

```
Projects/EternaVerse/
├── EternaVerseApp/          ← the game (React + Phaser), shared by both targets
├── EternaVerseApp_Backend/  ← the website's API, and desktop's local backend
└── EternaVerseDesktop/      ← this repo: window, installer, desktop-only glue
```

## Commands

| Command | What it does |
|---|---|
| `npm install` | Installs Electron and electron-builder (needs Node ≥ 22). |
| `npm run build:web` | Builds `../EternaVerseApp` against the local `/api` and copies it into `app/`. |
| `npm run build:server` | Copies `../EternaVerseApp_Backend` (runtime code only) into `server/` and installs its production dependencies. |
| `npm start` | Runs the game in a desktop window (run both builds first). |
| `npm run smoke` | Launches the app hidden on a throwaway profile and checks it signs in, reaches the dashboard and can save a universe (`-- --dev` uses `electron .`). |
| `npm run pack` | Builds an unpacked app in `release/win-unpacked/` (quick test, no installer). |
| `npm run dist` | Builds the installer, `release/EternaVerse-Setup-<version>.exe`. |
| `npm test` | Unit tests (URL resolver, API proxy, lockfile check, release script). |
| `npm run fix:lockfile` | Points `package-lock.json` back at the public npm registry (see below). |

**After `npm install` on a machine that uses a private npm mirror**, run
`npm run fix:lockfile` before committing. Otherwise the lockfile records the
mirror's addresses and CI can't install (`E401`). `npm test` and CI both
check for this.

`EV_WEB_DIR` and `EV_SERVER_DIR` point the builds at other checkouts.
`build:web` refuses any build that still points at `localhost:3000`, so a
developer build can't ship by accident.

## How it works

- **A real origin, not `file://`.** The game is served from
  `app://eternaverse/` (`src/main.js`, `src/resolve.js`). This keeps the
  browser router, `localStorage` saves and absolute asset paths working
  exactly as they do on the web. Paths without a file extension fall back to
  `index.html`, like the web host's SPA rewrite.
- **Sandboxed page.** The page has no Node access. `src/preload.js` exposes
  one read-only object, `window.eternaverseDesktop`, so web code can detect
  desktop. In a browser it is `undefined`, so the web build never depends on
  Electron.
- **Window behaviour.** Starts maximized, and remembers size, position and
  fullscreen between launches. F11 toggles fullscreen (ESC stays the game's
  own menu). There is no menu bar. Only one copy runs at a time. Links that
  leave the game open in the player's normal browser.
- **Offline backend.** On launch, `src/main.js` starts the bundled backend
  (`server/local/server.js`) on `127.0.0.1` at a random port. The game is
  built with `VITE_API_URL=/api`, so it calls `app://eternaverse/api/...` on
  its own origin, and `src/apiProxy.js` forwards those calls. Every request
  must carry a random per-launch key that only the shell knows, so other
  programs and web pages can't reach the saves through the open port. It is
  the same Express app and Mongoose models as the website. Only storage
  changes: one JSON file per document instead of MongoDB (the backend's
  `local/` folder). The game sees `window.eternaverseDesktop.offline` and
  signs in to the local profile on its own.
- **Packaging.** `server/` ships unpacked next to `app.asar`
  (`resources/server`, via `extraResources`) because it has its own
  `node_modules`.

## Known limits

- **Unsigned.** Windows SmartScreen warns about unsigned installers
  ("Windows protected your PC" → *More info* → *Run anyway*). Steam installs
  don't need a certificate. Selling the installer directly does: a Windows
  code-signing certificate costs about $200–400 a year.
- **Managed (work) PCs may block it.** Company security policy can refuse to
  run new unsigned executables, including electron-builder's own helper while
  it builds the installer (`spawn EPERM`). Build the installer on a personal
  machine or in CI.
- **Fonts come from Google Fonts.** Offline, the game falls back to system
  fonts until they're bundled.
- **The update notice needs internet.** It checks GitHub for a newer
  installer and stays silent when offline.
