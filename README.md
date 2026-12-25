# EternaVerse Desktop

The Windows desktop edition of EternaVerse: an Electron shell around the web
game, plus an installer.

**This repo has no game code.** The game lives in the sibling `EternaVerseApp`
repo. `npm run build:web` builds that repo and copies the result into `app/`,
and this shell runs it. To bring desktop up to date with the browser version,
rebuild here. Nothing gets ported or copied by hand.

```
Projects/EternaVerse/
├── EternaVerseApp/          ← the game (React + Phaser), shared by both targets
├── EternaVerseApp_Backend/  ← the API both targets talk to
└── EternaVerseDesktop/      ← this repo: window, installer, desktop-only glue
```

## Commands

| Command | What it does |
|---|---|
| `npm install` | Installs Electron and electron-builder (needs Node ≥ 22). |
| `npm run build:web` | Builds `../EternaVerseApp` against the **live** API and copies it into `app/`. |
| `npm start` | Runs the game in a desktop window (run `build:web` first). |
| `npm run smoke` | Launches the app hidden and checks the game renders (`-- --dev` uses `electron .`). |
| `npm run pack` | Builds an unpacked app in `release/win-unpacked/` (quick test, no installer). |
| `npm run dist` | Builds the installer, `release/EternaVerse-Setup-<version>.exe`. |
| `npm test` | Unit tests (URL resolver, lockfile check). |
| `npm run fix:lockfile` | Points `package-lock.json` back at the public npm registry (see below). |

**After `npm install` on a machine that uses a private npm mirror**, run
`npm run fix:lockfile` before committing. Otherwise the lockfile records the
mirror's addresses and CI can't install (`E401`). `npm test` and CI both
check for this.

To test against a local backend:
`EV_API_URL=http://localhost:3000/api npm run build:web`. Without
`EV_API_URL`, `build:web` refuses any build that still points at
`localhost:3000`, so a developer build can't ship by accident.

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
- **Online-only for now.** It uses the same live backend as the website, so
  the server's availability (the idle Atlas free tier) affects desktop
  players too. Offline mode is the planned next step.

## Known limits

- **Unsigned.** Windows SmartScreen warns about unsigned installers
  ("Windows protected your PC" → *More info* → *Run anyway*). Steam installs
  don't need a certificate. Selling the installer directly does: a Windows
  code-signing certificate costs about $200–400 a year.
- **Managed (work) PCs may block it.** Company security policy can refuse to
  run new unsigned executables, including electron-builder's own helper while
  it builds the installer (`spawn EPERM`). Build the installer on a personal
  machine or in CI.
- **Fonts come from Google Fonts** (online). Bundle them before offline mode.
