import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import worker from "../server/worker.mjs";

const origin = "https://example.org";
const key = randomBytes(48).toString("base64url");
const limiter = { limit: async () => ({ success: true }) };
const config = {
  MUSE_SECRET: key,
  LOGIN_LIMIT: limiter,
  RENDER_LIMIT: limiter,
  ASSETS: { fetch: async () => new Response("app") },
};
function get(path, cookie = "", env = config) {
  return worker.fetch(new Request(origin + path, { headers: { Cookie: cookie } }), env);
}
function post(path, body, auth = "", more = {}, env = config) {
  const form = body instanceof URLSearchParams;
  const payload = form ? body.toString() : JSON.stringify(body);
  return worker.fetch(
    new Request(origin + path, {
      method: "POST",
      headers: {
        "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json",
        Origin: origin,
        "Content-Length": String(Buffer.byteLength(payload)),
        Cookie: auth,
        ...more,
      },
      body: payload,
    }),
    env,
  );
}
const cookie = (r) => r.headers.get("Set-Cookie").split(";")[0];
async function login(profile) {
  const code = createHmac("sha256", key)
    .update("access:" + profile)
    .digest("base64url");
  const res = await post("/login", new URLSearchParams({ code }));
  assert.equal(res.status, 303);
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax"])
    assert(res.headers.get("Set-Cookie").includes(flag));
  return cookie(res);
}
test("Private by default and denies anonymous assets and data", async () => {
  assert.equal((await get("/", "", {})).status, 503);
  const index = await get("/");
  assert.match(await index.text(), /Private fitting room/);
  for (const path of ["/api/session", "/images/0.webp", "/api/keys", "/index.html"]) {
    const res = await get(path);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("Cache-Control"), /no-store/);
  }
  assert.equal((await post("/login", new URLSearchParams({ code: "bad" }))).status, 401);
  assert.equal((await post("/login", {}, "", { Origin: "https://example.net" })).status, 403);
  assert.equal(
    (
      await post(
        "/login",
        {},
        "",
        {},
        { ...config, LOGIN_LIMIT: { limit: async () => ({ success: false }) } },
      )
    ).status,
    429,
  );
});
test("Signed sessions provide distinct vault keys and separate encrypted provider cookies", async () => {
  const a = await login("one"),
    b = await login("two");
  const getSession = async (c) => (await get("/api/session", c)).json();
  const one = await getSession(a),
    two = await getSession(b);
  assert.equal(one.profile, "one");
  assert.equal(two.profile, "two");
  assert.notEqual(one.locker, two.locker);
  assert.equal((await get("/images/0.webp", a)).status, 200);
  const value = "sk-" + randomBytes(32).toString("hex");
  const res = await post("/api/keys", { provider: "openai", key: value }, a);
  assert.equal(res.status, 204);
  const jar = cookie(res);
  assert(!jar.includes(value));
  assert.equal((await getSession(a + "; " + jar)).openai, "device");
  assert.equal((await getSession(b + "; " + jar)).openai, "");
  assert.equal((await post("/logout", {}, a)).headers.getSetCookie().length, 3);
});
test("No external calls without a key, origin check and explicit confirmation", async () => {
  const person = await login("one");
  assert.equal((await post("/api/render", {}, person)).status, 503);
  assert.equal(
    (await post("/api/render", {}, person, {}, { ...config, OPENAI_API_KEY: "placeholder" })).status,
    400,
  );
  assert.equal((await post("/api/suggest", {}, person, { Origin: "https://example.net" })).status, 403);
});
test("Image request uses only supplied references and returns one JPEG", async (t) => {
  const user = await login("one");
  const img = "data:image/jpeg;base64," + btoa("example");
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.openai.com/v1/images/edits");
    assert.equal(opts.body.getAll("image[]").length, 4);
    assert.equal(opts.headers.Authorization, "Bearer test-credential");
    assert.equal(opts.body.get("output_format"), "jpeg");
    return Response.json({ data: [{ b64_json: btoa("image") }] });
  });
  const res = await post(
    "/api/render",
    { person: img, items: [null, img, null, img, null, img] },
    user,
    { "X-Muse-Try-On": "confirm" },
    { ...config, OPENAI_API_KEY: "test-credential" },
  );
  assert.equal(res.status, 200);
  assert((await res.json()).image.startsWith("data:image/jpeg;"));
  assert.equal(mock.mock.callCount(), 1);
});
test("Claude receives names and style request only and returns valid indices", async (t) => {
  const user = await login("two");
  const items = Array.from({ length: 6 }, (_, i) => ["sample " + i]);
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    const input = JSON.parse(JSON.parse(opts.body).messages[0].content);
    assert.deepEqual(input, { items, idea: "neutral" });
    return Response.json({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            indices: [0, 0, 0, 0, 0, 0],
            reason: "Neutral tones work well together.",
          }),
        },
      ],
    });
  });
  const res = await post(
    "/api/suggest",
    { items, idea: "neutral", other: "ignore" },
    user,
    { "X-Muse-Style": "confirm" },
    { ...config, ANTHROPIC_API_KEY: "placeholder" },
  );
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).indices, [0, 0, 0, 0, 0, 0]);
});
test("a forwarded hostname cannot override the request origin", async () => {
  const session = await login("one");
  const headers = { Origin: "https://untrusted.example", "X-Forwarded-Host": "untrusted.example" };
  assert.equal((await post("/logout", {}, session, headers)).status, 403);
  assert.equal((await post("/logout", {}, session)).status, 303);
});

test("retired portrait and mutation routes cannot stage, generate or edit models from an older tab", async (t) => {
  const requests = [];
  const upstream = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected provider");
  });
  const env = {
    ...config,
    OPENAI_API_KEY: "fake",
    WARDROBE: { fetch: async () => requests.push("storage") },
    RENDER_LIMIT: { limit: async () => requests.push("billed request") },
    ASSETS: { fetch: async () => requests.push("asset fallback") },
  };
  for (const path of ["/api/portrait", "/api/portrait/status", "/api/models"]) {
    assert.equal((await get(path)).status, 401);
    assert.equal((await post(path, {})).status, 401);
  }
  for (const profile of ["one", "two"]) {
    const session = await login(profile);
    assert.equal(
      (await post("/api/models/0", {}, session, { Origin: "https://not.example.org" }, env)).status,
      403,
    );
    for (const path of ["/api/portrait", "/api/portrait/status"]) {
      assert.equal((await get(path, session, env)).status, 404);
      const res = await post(
        path,
        { image: "old preview" },
        session,
        { "X-Muse-Try-On": "confirm" },
        env,
      );
      assert.equal(res.status, 404);
    }
    for (const path of [
      "/api/models/0",
      "/api/models/1",
      "/api/models/0/delete",
      "/api/models/1/delete",
    ])
      assert.equal(
        (await post(path, { previous: null, image: "old preview" }, session, {}, env)).status,
        405,
      );
  }
  assert.deepEqual(requests, []);
  assert.equal(upstream.mock.callCount(), 0);
});

test("ordinary outfit renders still use the profile request limit", async () => {
  const a = await login("one");
  const keys = [];
  const env = {
    ...config,
    OPENAI_API_KEY: "test",
    RENDER_LIMIT: {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: false };
      },
    },
  };
  const res = await post("/api/render", {}, a, {}, env);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("X-Muse-Issue"), "muse-rate");
  assert.equal(res.headers.get("Retry-After"), "60");
  assert.deepEqual(keys, ["one"]);
});

// These fixtures represent independent browser cookies. A fallback update
// replaces the OpenAI cookie, while keeping the primary credential in use.
const fakeKey = () => "sk-" + randomBytes(24).toString("hex");
async function setting(auth, provider, value, enabled) {
  const res = await post("/api/keys", { provider, key: value, enabled }, auth);
  assert.equal(res.status, 204);
  assert.equal(await res.text(), "");
  const header = res.headers.get("Set-Cookie");
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"]) assert(header.includes(flag));
  if (value) assert(!header.includes(value));
  return cookie(res);
}
async function imageAccount() {
  const user = await login("one");
  const primary = fakeKey(),
    backup = fakeKey();
  const signedIn = user + "; " + (await setting(user, "openai", primary));
  const optIn = async (value = "") => user + "; " + (await setting(signedIn, "fallback", value, true));
  return { user, primary, backup, signedIn, optIn };
}
const model = "gpt-image-2.6-flare";
const otherModel = "gpt-image-2.5-flare";
const imageFixture = "data:image/jpeg;base64," + btoa("sample");
const tryOn = (auth, more = {}) =>
  post(
    "/api/render",
    { mode: "fit", slot: 1, person: imageFixture, garment: imageFixture, ...more },
    auth,
    { "X-Muse-Try-On": "confirm" },
  );
const rejection = (status, code) => () =>
  Response.json({ error: { code, message: "private provider response" } }, { status });
function mockEdits(t) {
  const calls = [],
    replies = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    // Snapshot the model immediately. A second request can reuse the FormData.
    calls.push({
      url,
      authorization: opts.headers.Authorization,
      model: opts.body.get("model"),
      images: await Promise.all(opts.body.getAll("image[]").map((file) => file.text())),
    });
    return replies.length ? replies.shift()() : Response.json({ data: [{ b64_json: btoa("sample") }] });
  });
  return { calls, replies };
}

test("Fallback requires an existing device key, stays profile-bound and exposes only its mode", async (t) => {
  const { user, primary, backup, signedIn, optIn } = await imageAccount();
  const other = await login("two");
  const session = async (auth) => (await get("/api/session", auth)).json();
  const enable = { provider: "fallback", enabled: true, key: backup };
  assert.equal((await post("/api/keys", enable)).status, 401);
  assert.equal((await post("/api/keys", enable, user)).status, 409);
  assert.equal(
    (await post("/api/keys", enable, user, {}, { ...config, OPENAI_API_KEY: primary })).status,
    409,
  );
  assert.equal((await post("/api/keys", { ...enable, enabled: "true" }, signedIn)).status, 400);
  for (const bad of [primary, "sk-ant-" + randomBytes(24).toString("hex"), "bad"]) {
    assert.equal((await post("/api/keys", { ...enable, key: bad }, signedIn)).status, 422);
  }
  const modelOnly = await optIn();
  const both = await optIn(backup);
  const stored = both.slice(user.length + 2);
  assert.match(stored, /^__Host-muse-openai=/);
  assert(!stored.includes(primary) && !stored.includes(backup));
  const clean = await session(signedIn);
  assert.equal(clean.openai, "device");
  assert.equal(clean.fallback, "");
  assert.deepEqual(Object.keys(clean).sort(), ["anthropic", "fallback", "locker", "openai", "profile"]);
  assert.deepEqual(await session(modelOnly), { ...clean, fallback: "model" });
  assert.deepEqual(await session(both), { ...clean, fallback: "backup" });
  assert.deepEqual(await session(other + "; " + stored), await session(other));
  assert.equal((await post("/api/keys", enable, other + "; " + stored)).status, 409);

  const disabled = user + "; " + (await setting(both, "fallback", "", false));
  assert.deepEqual(await session(disabled), clean);
  const { calls, replies } = mockEdits(t);
  replies.push(rejection(401, "invalid_api_key"));
  const failed = await tryOn(disabled, { fallback: true, backup });
  assert.equal(failed.status, 422);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].authorization, "Bearer " + primary);
  assert.equal(failed.headers.get("X-Muse-Fallback"), null);
  const cleared = await post("/api/keys", { provider: "openai", key: "" }, both);
  assert.equal(cleared.status, 204);
  assert.match(cleared.headers.get("Set-Cookie"), /Max-Age=0/);
  const removed = user + "; " + cookie(cleared);
  assert.deepEqual(await session(removed), await session(user));
  assert.equal((await tryOn(removed)).status, 503);
  assert.equal(calls.length, 1);
});

test("An approved image retry switches exactly one credential or one model after a known rejection", async (t) => {
  const { primary, backup, signedIn, optIn } = await imageAccount();
  const both = await optIn(backup),
    modelOnly = await optIn();
  const { calls, replies } = mockEdits(t);
  const expected = (key, model) => ({
    url: "https://api.openai.com/v1/images/edits",
    authorization: "Bearer " + key,
    model,
    images: ["sample", "sample"],
  });
  for (const [auth, status, code, mode] of [
    [both, 429, "insufficient_quota", "backup"],
    [both, 401, "invalid_api_key", "backup"],
    [both, 429, "rate_limit_exceeded", "backup"],
    [modelOnly, 429, "rate_limit_exceeded", "model"],
    [modelOnly, 404, "model_not_found", "model"],
    [both, 404, "model_not_found", "model"],
  ]) {
    calls.length = 0;
    replies.push(rejection(status, code));
    const res = await tryOn(auth);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("X-Muse-Fallback"), mode);
    assert.deepEqual(await res.json(), { image: imageFixture });
    assert.deepEqual(calls, [
      expected(primary, model),
      mode === "backup" ? expected(backup, model) : expected(primary, otherModel),
    ]);
  }
  calls.length = 0;
  replies.push(rejection(401, "invalid_api_key"), rejection(429, "insufficient_quota"));
  const exhausted = await tryOn(both);
  assert.equal(exhausted.status, 429);
  assert.equal(exhausted.headers.get("X-Muse-Fallback"), "backup");
  assert.equal(exhausted.headers.get("X-Muse-Issue"), "openai-quota");
  assert.equal(await exhausted.text(), "");
  assert.deepEqual(calls, [expected(primary, model), expected(backup, model)]);
  for (const auth of [signedIn, modelOnly]) {
    calls.length = 0;
    replies.push(rejection(429, "insufficient_quota"));
    const res = await tryOn(auth);
    assert.equal(res.status, 429);
    assert.deepEqual(calls, [expected(primary, model)]);
  }
});

test("Opt-in never replays moderation, ambiguous failures, timeouts or server errors", async (t) => {
  const { primary, backup, optIn } = await imageAccount();
  const auth = await optIn(backup);
  const { calls, replies } = mockEdits(t);
  for (const [reply, status] of [
    [rejection(400, "moderation_blocked"), 422],
    [rejection(400, "content_policy_violation"), 422],
    [rejection(400, "invalid_image"), 422],
    [rejection(429, "unknown"), 429],
    [rejection(404, "unknown"), 502],
    [rejection(403, "permission_denied"), 422],
    [rejection(503, "rate_limit_exceeded"), 502],
    [rejection(500, "insufficient_quota"), 502],
    [() => new Response(null, { status: 307 }), 502],
    [() => Response.json({ data: [] }), 502],
    [
      () => {
        throw new DOMException("timeout", "TimeoutError");
      },
      502,
    ],
  ]) {
    calls.length = 0;
    replies.push(reply);
    const res = await tryOn(auth);
    assert.equal(res.status, status);
    assert.equal(res.headers.get("X-Muse-Fallback"), null);
    assert.equal(await res.text(), "");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].authorization, "Bearer " + primary);
  }
});

test("Claude can send the same names and request to OpenAI only on explicit text fallback", async (t) => {
  const { primary, backup, signedIn, optIn } = await imageAccount();
  const claudeKey = "sk-ant-" + randomBytes(24).toString("hex");
  const claude = await setting(signedIn, "anthropic", claudeKey);
  const both = (await optIn(backup)) + "; " + claude;
  const items = Array.from({ length: 8 }, (_, i) => ["piece " + i]);
  const idea = "neutral tones";
  const send = (auth, fallback) =>
    post(
      "/api/suggest",
      { items, idea, fallback, photo: "private-photo", other: "private-note" },
      auth,
      { "X-Muse-Style": "confirm" },
    );
  const output = { indices: items.map(() => 0), reason: "A tonal look." };
  const calls = [];
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, headers: opts.headers, body });
    if (url === "https://api.anthropic.com/v1/messages") return rejection(429, "rate_limit_error")();
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  for (const [auth, enabled] of [
    [both, undefined],
    [both, false],
    [both, "true"],
    [(await login("one")) + "; " + claude, true],
  ]) {
    calls.length = 0;
    const res = await send(auth, enabled);
    assert.equal(res.status, 429);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  }
  calls.length = 0;
  const res = await send(both, true);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Muse-Fallback"), "openai");
  assert.deepEqual(await res.json(), output);
  assert.equal(calls.length, 2);
  const [first, second] = calls;
  assert.equal(first.url, "https://api.anthropic.com/v1/messages");
  assert.equal(first.headers["x-api-key"], claudeKey);
  assert.equal(first.headers.Authorization, undefined);
  assert.equal(second.url, "https://api.openai.com/v1/chat/completions");
  assert.deepEqual(second.headers, {
    Authorization: "Bearer " + primary,
    "Content-Type": "application/json",
  });
  assert.equal(second.body.store, false);
  const userMessage = { role: "user", content: JSON.stringify({ items, idea }) };
  assert.deepEqual(first.body.messages, [userMessage]);
  assert.deepEqual(second.body.messages, [
    { role: "developer", content: first.body.system },
    userMessage,
  ]);
  for (const { body } of calls) {
    const content = JSON.stringify(body);
    for (const value of [primary, backup, claudeKey, "private-photo", "private-note"])
      assert(!content.includes(value));
  }
  const before = mock.mock.callCount();
  mock.mock.mockImplementationOnce(rejection(503, "overloaded_error"));
  assert.equal((await send(both, true)).status, 502);
  assert.equal(mock.mock.callCount(), before + 1);
});
