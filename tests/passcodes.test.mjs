import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { checkPin, setPin, resetAfterRecovery } from "../server/passcodes.mjs";

// Synthetic PINs and a different temporary key for each in-memory bucket.
const first = "0619",
  second = "8763",
  wrong = "6173";
function mock() {
  const calls = [];
  const bucket = "test-passcodes-" + crypto.randomUUID();
  const base = "https://" + bucket + ".s3.us-east-1.amazonaws.com/closet/";
  const env = {
    MUSE_SECRET: randomBytes(48).toString("base64url"),
    S3_BUCKET: bucket,
    calls,
    version: 0,
    missing: 403,
    state: () => JSON.parse(env.record),
    WARDROBE: {
      async fetch(url, { method, headers, body, redirect }) {
        assert.equal(redirect, "manual");
        assert(url.startsWith(base));
        const path = url.slice(base.length);
        const h = new Headers(headers);
        calls.push({ method, path, h });
        const injected = env.fault?.(method, path);
        if (injected) return injected;
        if (path === "index.json") {
          assert.equal(method, "HEAD");
          return new Response(null, { status: 200 });
        }
        assert.equal(path, "security/passcodes.json");
        const etag = '"' + env.version + '"';
        if (method === "PUT") {
          assert.equal(h.get("Content-Type"), "application/json");
          assert.equal(h.get("Cache-Control"), "private, no-store");
          assert(h.has("If-Match") || h.get("If-None-Match") === "*");
          if (env.record === undefined ? h.get("If-None-Match") !== "*" : h.get("If-Match") !== etag)
            return new Response(null, { status: 412 });
          env.record = body;
          env.version++;
          return new Response(null, { status: 200 });
        }
        assert(["GET", "HEAD"].includes(method));
        if (env.record === undefined) return new Response(null, { status: env.missing });
        if (h.has("If-Match") && h.get("If-Match") !== etag) return new Response(null, { status: 412 });
        return new Response(method === "GET" ? env.record : null, { headers: { ETag: etag } });
      },
    },
  };
  return env;
}

async function setup() {
  const env = mock();
  assert.equal(await setPin(env, "one", first), "ok");
  assert.equal(await setPin(env, "two", second), "ok");
  return env;
}

test("strict four-digit PINs reject predictable choices and non-ASCII input", async () => {
  const env = mock();
  for (const value of [
    "",
    null,
    undefined,
    {},
    ["0619"],
    519270,
    " 51927",
    "0619\n",
    "05192",
    "06190",
    "１２３４５６",
    "١٢٣٤٥٦",
    "1e0003",
  ]) {
    assert.equal(await setPin(env, "one", value), "invalid");
    assert.equal(await checkPin(env, value), null);
  }
  for (const pin of [
    "0000",
    "1234",
    "9876",
    "222222",
    "999999",
    "123456",
    "654321",
    "012345",
    "890123",
    "210987",
    "121212",
    "321321",
    "112233",
    "777222",
    "123321",
    "147258",
  ])
    assert.equal(await setPin(env, "two", pin), "invalid");
  assert.equal(await setPin(env, "other", first), "invalid");
  assert.equal(env.calls.length, 0);
});

test("uses domain-separated HMACs, verifies both profiles, never stores plaintext and skips clean login writes", async (t) => {
  const env = mock();
  assert.equal(await setPin(env, "one", first), "ok");
  assert.equal(env.calls.filter((c) => c.path === "index.json").length, 1);
  assert.equal(env.calls.find((c) => c.method === "PUT").h.get("If-None-Match"), "*");
  const verify = t.mock.method(crypto.subtle, "verify");
  assert.equal(await checkPin(env, first), "one");
  assert.equal(verify.mock.callCount(), 2);
  assert.equal(await setPin(env, "two", first), "conflict");
  assert.equal(await setPin(env, "two", second), "ok");
  const expected = (profile, pin) =>
    createHmac("sha256", env.MUSE_SECRET)
      .update("pin:" + profile + ":" + pin)
      .digest("base64");
  assert.deepEqual(env.state().pins, { one: expected("one", first), two: expected("two", second) });
  for (const value of [first, second, env.MUSE_SECRET])
    assert(!env.record.includes(JSON.stringify(value)));
  const before = env.version;
  assert.equal(await checkPin(env, first), "one");
  assert.equal(await checkPin(env, second), "two");
  assert.equal(env.version, before);
  assert.equal(await setPin(env, "one", second), "conflict");
  assert.equal(await setPin(env, "one", wrong), "ok");
  assert.equal(await checkPin(env, first), null);
  assert.equal(await checkPin(env, wrong), "one");
  assert.equal(await checkPin(env, second), "two");
});

test("both profiles share lockouts with 15, 30 and 60 minute escalation and no reset at expiry", async (t) => {
  let now = 1700000000000;
  t.mock.method(Date, "now", () => now);
  const env = await setup();
  for (let n = 1; n <= 4; n++) assert.equal(await checkPin(env, wrong), null);
  for (const [i, minutes] of [15, 30, 60].entries()) {
    assert.equal(await checkPin(env, wrong), "limited");
    assert.equal(env.state().failures, i + 5);
    assert.equal(env.state().lockedUntil, now + minutes * 60_000);
    const version = env.version;
    now += minutes * 60_000 - 1;
    assert.equal(await checkPin(env, first), "limited");
    assert.equal(await checkPin(env, second), "limited");
    assert.equal(await checkPin(env, wrong), "limited");
    assert.equal(env.version, version);
    now++;
  }
  assert.equal(await checkPin(env, second), "two");
  assert.equal(env.state().failures, 0);
  assert.equal(env.state().lockedUntil, 0);
  assert.equal(await checkPin(env, wrong), null);
  assert.equal(env.state().failures, 1);
  assert.equal(await checkPin(env, first), "one");
  assert.equal(env.state().failures, 0);
});

test("PIN recovery preserves existing throttling, then 24 hours of inactivity resets the streak", async (t) => {
  let now = 1700000000000;
  t.mock.method(Date, "now", () => now);
  const env = await setup();
  for (let i = 0; i < 5; i++) await checkPin(env, wrong);
  assert.equal(await setPin(env, "one", "0183"), "ok");
  assert.equal(await checkPin(env, "0183"), "limited");
  now += 24 * 60 * 60_000 - 1;
  assert.equal(await checkPin(env, wrong), "limited");
  assert.equal(env.state().failures, 6);
  now += 24 * 60 * 60_000;
  assert.equal(await checkPin(env, wrong), null);
  assert.equal(env.state().failures, 1);
  assert.equal(await checkPin(env, "0183"), "one");
});

test("racing setup requests cannot assign one PIN twice and concurrent attempts cannot lose failures", async () => {
  const env = mock();
  env.missing = 404;
  const results = await Promise.all([setPin(env, "one", first), setPin(env, "two", first)]);
  assert.deepEqual(results.sort(), ["conflict", "ok"]);
  assert(!env.calls.some((c) => c.path === "index.json"));
  const attempts = await Promise.all(Array.from({ length: 16 }, () => checkPin(env, wrong)));
  assert.equal(attempts.filter((v) => v === null).length, 4);
  assert.equal(attempts.filter((v) => v === "limited").length, 12);
  assert.equal(env.state().failures, 5);
  assert.equal(await checkPin(env, first), "limited");
});

test("a concurrently replaced PIN cannot sign in after a stale verification", async () => {
  const env = await setup();
  const replacement = mock();
  replacement.MUSE_SECRET = env.MUSE_SECRET;
  await setPin(replacement, "one", wrong);
  env.fault = (method, path) => {
    if (method === "HEAD" && path === "security/passcodes.json") {
      env.fault = undefined;
      env.record = replacement.record;
      env.version++;
    }
  };
  assert.equal(await checkPin(env, first), null);
  assert.equal(await checkPin(env, wrong), "one");
});

test("storage outages, bad records, inaccessible slots and exhausted CAS retries all fail closed", async () => {
  const env = await setup();
  const original = env.record;
  for (const fail of [
    (method) => (method === "PUT" ? 503 : 0),
    (method) => (method === "PUT" ? 412 : 0),
    (method) => (method === "PUT" ? 409 : 0),
    () => 403,
    (method) => (method === "GET" ? 403 : 0),
    () => 503,
  ]) {
    env.fault = (method) =>
      fail(method) ? new Response("private storage details", { status: fail(method) }) : null;
    await assert.rejects(checkPin(env, wrong), { message: "Passcode storage unavailable" });
    await assert.rejects(setPin(env, "one", wrong), { message: "Passcode storage unavailable" });
    assert.equal(env.record, original);
  }
  env.fault = undefined;
  for (const bad of [
    "{",
    "{}",
    JSON.stringify({ ...env.state(), pins: { one: "bad", two: null } }),
    JSON.stringify({ ...env.state(), failures: 7, lockedUntil: 0 }),
  ]) {
    env.record = bad;
    await assert.rejects(checkPin(env, first), { message: "Passcode storage unavailable" });
    await assert.rejects(setPin(env, "one", wrong), { message: "Passcode storage unavailable" });
    assert.equal(env.record, bad);
  }
});

test("correct entry cannot bypass an unavailable failure reset", async () => {
  const env = await setup();
  assert.equal(await checkPin(env, wrong), null);
  env.fault = (method) => (method === "PUT" ? new Response(null, { status: 500 }) : null);
  await assert.rejects(checkPin(env, first), { message: "Passcode storage unavailable" });
  assert.equal(env.state().failures, 1);
});

test("After eight failures only the long recovery credential can re-enable PIN entry", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const env = await setup();
  for (let i = 0; i < 8; i++) {
    await checkPin(env, wrong);
    now += 3600000;
  }
  now += 48 * 3600000;
  assert.equal(await checkPin(env, second), "recovery");
  await resetAfterRecovery(env);
  assert.equal(await checkPin(env, second), "two");
  assert.equal(await setPin(env, "one", "0808"), "ok");
  assert.equal(await checkPin(env, "0808"), "one");
});
