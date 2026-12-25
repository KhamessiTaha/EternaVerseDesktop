// src/resolve.js - map an app://eternaverse/... request to a file in ./app.
//
// Pure (fs.existsSync is injected) so it unit-tests without Electron.
//   - a real file is served as-is;
//   - a path with no file extension is a client-side ROUTE (/dashboard,
//     /universe/123) and gets index.html, exactly like the web host's SPA
//     rewrite (vercel.json) - the React router takes it from there;
//   - a missing file WITH an extension is a 404, not index.html, so a broken
//     asset fails loudly instead of loading HTML as an image;
//   - nothing outside ./app is ever reachable, however the URL is spelled.
const path = require("node:path");

function resolveAppFile(appDir, requestUrl, exists) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  // A decoded backslash is a path separator on Windows: no legitimate asset
  // name has one, so refuse it (and NUL) outright.
  if (/[\\\0]/.test(pathname)) return null;
  const root = path.resolve(appDir);
  const target = path.resolve(root, `.${pathname}`);
  if (target !== root && !target.startsWith(root + path.sep)) return null;

  if (target !== root && exists(target) && path.extname(target)) return target;
  if (!path.extname(pathname)) return path.join(root, "index.html");
  return null;
}

module.exports = { resolveAppFile };
