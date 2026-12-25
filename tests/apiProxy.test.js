const { test } = require("node:test");
const assert = require("node:assert/strict");
const { apiTarget, forward } = require("../src/apiProxy");

test("only /api paths are forwarded, always to loopback on the backend's port", () => {
  assert.equal(apiTarget("app://eternaverse/api/universe?x=1", 5123), "http://127.0.0.1:5123/api/universe?x=1");
  assert.equal(apiTarget("app://eternaverse/api", 5123), "http://127.0.0.1:5123/api");
  assert.equal(apiTarget("app://eternaverse/apiary", 5123), null);
  assert.equal(apiTarget("app://eternaverse/dashboard", 5123), null);
  assert.equal(apiTarget("app://eternaverse/assets/api/x.js", 5123), null);
  // URL parsing resolves dot segments before we look, so this is a page path.
  assert.equal(apiTarget("app://eternaverse/api/../dashboard", 5123), null);
});

test("forward adds the backend key, drops browser-only headers and passes the body", async () => {
  let seen;
  const fakeFetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ ok: true }), {
      status: 201, headers: { "content-type": "application/json", "content-length": "11", "content-encoding": "gzip" },
    });
  };
  const request = new Request("app://eternaverse/api/universe", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer t", origin: "app://eternaverse" },
    body: JSON.stringify({ name: "Hearth" }),
  });

  const res = await forward(request, "http://127.0.0.1:1/api/universe", { "x-key": "secret" }, fakeFetch);

  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers.get("x-key"), "secret");
  assert.equal(seen.init.headers.get("authorization"), "Bearer t");
  assert.equal(seen.init.headers.get("origin"), null);
  assert.deepEqual(JSON.parse(Buffer.from(seen.init.body).toString()), { name: "Hearth" });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("content-encoding"), null, "fetch already decoded the body");
  assert.deepEqual(await res.json(), { ok: true });
});

test("a backend that can't be reached becomes a 502, and 204s carry no body", async () => {
  const down = await forward(new Request("app://eternaverse/api/x"), "http://127.0.0.1:1/api/x", {}, async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.equal(down.status, 502);
  assert.match((await down.json()).error, /ECONNREFUSED/);

  const empty = await forward(new Request("app://eternaverse/api/x"), "http://127.0.0.1:1/api/x", {}, async () =>
    new Response(null, { status: 204 }));
  assert.equal(empty.status, 204);
});
