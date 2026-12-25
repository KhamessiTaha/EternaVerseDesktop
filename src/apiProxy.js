// src/apiProxy.js - hand the game's /api calls to the local backend.
//
// The game is built with VITE_API_URL=/api, so it calls
// app://eternaverse/api/... - its own origin: no CORS, no mixed content, no
// port baked into the build. The shell's protocol handler passes those
// requests here, and they're forwarded to the backend on 127.0.0.1 with the
// per-launch key the backend demands (which the page itself never sees).

const HOP_BY_HOP = ["host", "origin", "referer", "connection", "content-length", "transfer-encoding", "keep-alive"];
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);

/** The backend URL for an app:// request, or null if it isn't an API call. */
function apiTarget(requestUrl, port) {
  const url = new URL(requestUrl);
  if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) return null;
  return `http://127.0.0.1:${port}${url.pathname}${url.search}`;
}

async function forward(request, target, extraHeaders = {}, fetchImpl = fetch) {
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP) headers.delete(name);
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : Buffer.from(await request.arrayBuffer());

  let res;
  try {
    res = await fetchImpl(target, { method, headers, body, redirect: "manual" });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: `Local game server unavailable: ${err.message}` }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }

  // fetch already decoded the body, so the original framing headers would lie.
  const out = new Headers(res.headers);
  for (const name of ["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]) out.delete(name);
  const passBody = method !== "HEAD" && !NO_BODY_STATUS.has(res.status);
  return new Response(passBody ? res.body : null, { status: res.status, statusText: res.statusText, headers: out });
}

module.exports = { apiTarget, forward };
