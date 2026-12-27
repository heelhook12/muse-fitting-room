import test from "node:test";
import assert from "node:assert/strict";
import { closet } from "../server/closet.mjs";

// One-pixel fixtures in the three canvas output formats, including Safari's PNG fallback.
const thumb = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vz0AAA=";
const pic =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4//8/AAX+Av5Y8msOAAAAAElFTkSuQmCC";
const source =
  "data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z";
const piece = () => ({ id: crypto.randomUUID(), slot: 2, name: "Áo khoác", thumb, fitted: pic });
const end = "https://example.org/api/closet";
const get = (env, path = "", profile = "one") =>
  closet(
    new Request(end + path, { headers: { Cookie: "visitor", Authorization: "private" } }),
    env,
    profile,
  );
function post(env, value, path = "", headers = {}, profile = "one") {
  const body = JSON.stringify(value);
  return closet(
    new Request(end + path, {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        ...headers,
      },
    }),
    env,
    profile,
  );
}
const move = (env, id, wardrobe, previous, profile = "one") =>
  post(env, { wardrobe, previous }, "/" + id + "/wardrobe", {}, profile);
const fit = (env, id, body = { fitted: pic, thumb }) => post(env, body, "/" + id + "/fit");
const purge = (env, id) => post(env, {}, "/" + id + "/purge");
const drop = (env, id) => post(env, {}, "/" + id + "/delete");
const list = async (env, profile = "one") => (await (await get(env, "", profile)).json()).items;

function mock() {
  const objects = new Map(),
    calls = [];
  const S3_BUCKET = "test-" + crypto.randomUUID();
  const prefix = "https://" + S3_BUCKET + ".s3.us-east-1.amazonaws.com/closet/";
  let version = 0;
  function put(key, body, type = "application/json") {
    objects.set(key, { body, type, etag: '"' + ++version + '"' });
  }
  const env = {
    S3_BUCKET,
    objects,
    calls,
    put,
    WARDROBE: {
      async fetch(url, init) {
        const key = url.slice(prefix.length),
          { method, body } = init;
        const headers = new Headers(init.headers);
        const call = { method, key, headers, redirect: init.redirect, url };
        calls.push(call);
        assert(url.startsWith(prefix));
        assert(!headers.has("Cookie") && !headers.has("Authorization"));
        assert.equal(init.redirect, "manual");
        const injected = env.fault?.(call);
        if (injected) return injected;
        const previous = objects.get(key);
        if (method === "HEAD") return new Response(null, { status: previous ? 200 : 404 });
        if (method === "GET") {
          if (!previous) return new Response("missing", { status: 404 });
          if (headers.get("If-None-Match") === previous.etag) return new Response(null, { status: 304 });
          return new Response(previous.body, {
            headers: {
              "Content-Type": previous.type,
              ETag: previous.etag,
              "x-amz-id-2": "sensitive",
              "Cache-Control": "public",
            },
          });
        }
        if (method === "DELETE") {
          objects.delete(key);
          return new Response(null, { status: 204 });
        }
        assert.equal(method, "PUT");
        if (key === "index.json") {
          assert(headers.has("If-Match") || headers.get("If-None-Match") === "*");
          if (
            previous ? headers.get("If-Match") !== previous.etag : headers.get("If-None-Match") !== "*"
          )
            return new Response(null, { status: 412 });
        }
        put(key, body, headers.get("Content-Type"));
        env.afterWrite?.(call);
        return new Response(null, { headers: { ETag: objects.get(key).etag } });
      },
    },
  };
  return env;
}

test("shared catalog exposes metadata and private media only, and both mutations are idempotent", async () => {
  const env = mock();
  assert.deepEqual(await list(env), []);
  const first = piece(),
    second = { ...piece(), name: "Café", slot: 5 };
  const { item } = await (await post(env, first)).json();
  assert.deepEqual(item, {
    id: first.id,
    slot: first.slot,
    name: first.name,
    created: item.created,
    fitted: true,
    wardrobe: "studio",
  });
  assert(Number.isSafeInteger(item.created));
  const count = env.calls.filter((c) => c.method === "PUT").length;
  assert.deepEqual((await (await post(env, first)).json()).item, item);
  assert.equal(env.calls.filter((c) => c.method === "PUT").length, count);
  const next = (await (await post(env, second)).json()).item;
  assert.deepEqual(await list(env), [next, item]);
  assert.equal(env.objects.size, 5);
  for (const [action, data] of Object.entries({ thumb, fitted: pic })) {
    const r = await get(env, "/" + item.id + "/" + action);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Content-Type"), data.slice(5, data.indexOf(";")));
    assert.match(r.headers.get("Cache-Control"), /private, no-store/);
    assert.equal(r.headers.get("x-amz-id-2"), null);
    assert.equal(Buffer.from(await r.arrayBuffer()).toString("base64"), data.split(",")[1]);
  }
  assert.equal((await drop(env, item.id)).status, 204);
  assert.equal((await drop(env, item.id)).status, 204);
  assert.deepEqual(await list(env), [next]);
  assert.equal((await get(env, "/" + item.id + "/cutout")).status, 404);
  assert.equal(env.objects.size, 3);
});

test("invalid names, IDs, image signatures, lengths and actions cannot reach storage", async () => {
  const env = mock(),
    p = piece();
  for (const bad of [
    { wardrobe: null },
    { wardrobe: "Muse" },
    { wardrobe: 1 },
    { wardrobe: ["both"] },
    { slot: -1 },
    { slot: 8 },
    { slot: 6.5 },
    { slot: "7" },
    { slot: 1.2 },
    { slot: "3" },
    { name: "  " },
    { name: "private\nname" },
    { name: "a".repeat(46) },
    { name: null },
    { id: "../index.json" },
    { id: "-".repeat(36) },
    { id: [p.id] },
    { fitted: "https://example.org/private" },
    { pic },
    { source },
    { other: "unused" },
    { fitted: undefined, pic, source },
    { fitted: undefined },
    { thumb: undefined },
    { fitted: true },
    { thumb: "data:image/svg+xml;base64,YQ==" },
    { fitted: source.replace("jpeg", "png") },
    { fitted: pic.replace("png", "webp") },
    { thumb: pic.replace("png", "jpeg") },
    { thumb: thumb.slice(0, -4) },
    { fitted: "data:image/jpeg;base64,ZZZZ" },
  ])
    assert.equal((await post(env, { ...p, ...bad })).status, 400);
  assert.equal(
    (await post(env, { ...p, thumb: "data:image/png;base64," + "A".repeat(700000) })).status,
    413,
  );
  assert.equal((await post(env, p, "", { "Content-Length": "16700001" })).status, 413);
  assert.equal((await post(env, p, "", { "Content-Length": "1" })).status, 400);
  assert.equal((await post(env, p, "", { "Content-Type": "text/plain" })).status, 415);
  assert.equal(
    (
      await closet(
        new Request(end, {
          method: "POST",
          body: "{}",
          headers: { "Content-Type": "application/json" },
        }),
        env,
        "one",
      )
    ).status,
    411,
  );
  assert.equal((await get(env, "/foo/thumb")).status, 404);
  assert.equal((await get(env, "/" + p.id + "/index.json")).status, 404);
  assert.equal((await get(env, "/" + p.id + "/delete")).status, 405);
  assert.equal((await post(env, { unexpected: true }, "/" + p.id + "/delete")).status, 400);
  assert.equal((await post(env, p, "/" + p.id + "/thumb")).status, 405);
  assert.equal((await fit(env, p.id, { fitted: pic, thumb, source })).status, 400);
  assert.equal((await fit(env, p.id, { fitted: pic, thumb, pic })).status, 400);
  assert.equal((await fit(env, p.id, { fitted: pic, thumb, id: p.id })).status, 400);
  assert.equal((await fit(env, p.id, { fitted: "bad", thumb })).status, 400);
  assert.equal((await post(env, { name: p.name }, "/" + p.id + "/purge")).status, 400);
  assert.equal((await get(env, "/" + p.id + "/purge")).status, 405);
  assert.equal((await get(env, "/" + p.id + "/fit")).status, 405);
  assert.equal(env.calls.length, 0);
  assert.equal((await get({})).status, 503);
});

test("concurrent uploads preserve both items, deduplicate an ID, and clean the losing generation", async () => {
  const env = mock(),
    a = piece(),
    b = piece();
  const results = await Promise.all([post(env, a), post(env, b), post(env, a)]);
  for (const r of results) assert.equal(r.status, 200);
  assert.deepEqual(await results[0].json(), await results[2].json());
  assert.deepEqual(new Set((await list(env)).map((p) => p.id)), new Set([a.id, b.id]));
  assert.equal(env.objects.size, 5);
  assert.equal((await get(env, "/" + a.id + "/thumb")).status, 200);
  const concurrent = await Promise.all([drop(env, a.id), drop(env, b.id)]);
  assert.deepEqual(
    concurrent.map((r) => r.status),
    [204, 204],
  );
  assert.deepEqual(await list(env), []);
  assert.equal(env.objects.size, 1);
});

test("failed media and index writes leave no published piece or leaked S3 error details", async () => {
  for (const suffix of ["/fitted", "index.json"]) {
    const env = mock();
    env.fault = ({ method, key }) =>
      method === "PUT" && key.endsWith(suffix)
        ? new Response("sensitive bucket details", { status: 403 })
        : null;
    const r = await post(env, piece());
    assert.equal(r.status, 502);
    assert.equal(await r.text(), "");
    assert.deepEqual(await list(env), []);
    assert.equal(env.objects.size, 0);
  }
  const env = mock();
  env.fault = ({ key, method }) =>
    key === "index.json" && method === "PUT" ? new Response(null, { status: 409 }) : null;
  assert.equal((await post(env, piece())).status, 503);
  assert.equal(env.objects.size, 0);
  env.put("index.json", "invalid catalog");
  assert.equal((await post(env, piece())).status, 502);
  assert.equal(env.objects.get("index.json").body, "invalid catalog");
});

test("ambiguous successful commit preserves the published photos", async () => {
  const env = mock(),
    p = piece();
  env.afterWrite = ({ key }) => {
    if (key === "index.json") throw Error("connection closed");
  };
  assert.equal((await post(env, p)).status, 200);
  assert.equal(env.objects.size, 3);
  assert.equal((await get(env, "/" + p.id + "/fitted")).status, 200);
});

test("interrupted deletions hide all media immediately and resume cleanup on retry", async () => {
  const env = mock(),
    p = piece();
  assert.equal((await post(env, p)).status, 200);
  env.fault = ({ key, method }) =>
    method === "DELETE" && key.endsWith("/fitted") ? new Response(null, { status: 503 }) : null;
  assert.equal((await drop(env, p.id)).status, 502);
  assert.deepEqual(await list(env), []);
  assert.equal((await get(env, "/" + p.id + "/fitted")).status, 404);
  assert.equal((await post(env, p)).status, 409);
  assert.equal(env.objects.size, 2);
  env.fault = undefined;
  assert.equal((await drop(env, p.id)).status, 204);
  assert.equal(env.objects.size, 1);
  assert.deepEqual(JSON.parse(env.objects.get("index.json").body), { items: [], retiring: [] });
});

test("10,000 items load newest first without object listing, pagination loss or duplicate IDs", async () => {
  const env = mock();
  const items = Array.from({ length: 9999 }, (_, i) => ({
    id: crypto.randomUUID(),
    revision: crypto.randomUUID(),
    name: "Garment " + i,
    slot: i % 8,
    created: i,
  }));
  env.put("index.json", JSON.stringify({ items }));
  const p = piece();
  assert.equal((await post(env, p)).status, 200);
  const all = await list(env);
  assert.equal(all.length, 10000);
  assert.equal(new Set(all.map((x) => x.id)).size, 10000);
  assert.equal(all[0].id, p.id);
  assert.equal(all.at(-1).created, 0);
  assert.equal((await post(env, p)).status, 200);
  assert.equal((await post(env, piece())).status, 507);
  assert.equal((await drop(env, p.id)).status, 204);
  assert.equal((await list(env)).length, 9999);
});

test("both authenticated profiles share clothes, while anonymous and foreign-origin requests never reach S3", async () => {
  const { default: worker } = await import("../server/worker.mjs");
  const { randomBytes, createHmac } = await import("node:crypto");
  const env = {
    ...mock(),
    MUSE_SECRET: randomBytes(48).toString("base64url"),
    LOGIN_LIMIT: { limit: async () => ({ success: true }) },
  };
  const origin = new URL(end).origin;
  async function signIn(profile) {
    const code = createHmac("sha256", env.MUSE_SECRET)
      .update("access:" + profile)
      .digest("base64url");
    const login = await worker.fetch(
      new Request(origin + "/login", {
        method: "POST",
        body: new URLSearchParams({ code }),
        headers: { Origin: origin, "Content-Length": String(code.length + 5) },
      }),
      env,
    );
    assert.equal(login.status, 303);
    return login.headers.get("Set-Cookie").split(";")[0];
  }
  const a = await signIn("one"),
    b = await signIn("two");
  // Authenticated recovery sign-ins already checked the shared PIN throttle.
  const atSignIn = env.calls.length;
  const p = piece(),
    body = JSON.stringify(p);
  const upload = (cookie, from) =>
    worker.fetch(
      new Request(end, {
        method: "POST",
        body,
        headers: {
          Cookie: cookie,
          Origin: from,
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
        },
      }),
      env,
    );
  assert.equal((await upload("", origin)).status, 401);
  assert.equal((await upload(a, "https://different.example.org")).status, 403);
  assert.equal((await worker.fetch(new Request(end), env)).status, 401);
  for (const action of ["purge", "fit", "wardrobe"]) {
    const path = end + "/" + p.id + "/" + action;
    for (const [cookie, from, status] of [
      ["", origin, 401],
      [a, "https://different.example.org", 403],
    ]) {
      const req = new Request(path, {
        method: "POST",
        body: "{}",
        headers: {
          Cookie: cookie,
          Origin: from,
          "Content-Type": "application/json",
          "Content-Length": "2",
        },
      });
      assert.equal((await worker.fetch(req, env)).status, status);
    }
  }
  assert.equal(env.calls.length, atSignIn);
  assert.equal((await upload(a, origin)).status, 200);
  const response = await worker.fetch(new Request(end, { headers: { Cookie: b } }), env);
  assert.deepEqual(
    (await response.json()).items.map((item) => [item.id, item.wardrobe]),
    [[p.id, "studio"]],
  );
  const url = end + "/" + p.id + "/fitted";
  assert.equal((await worker.fetch(new Request(url), env)).status, 401);
  const photo = await worker.fetch(new Request(url, { headers: { Cookie: b } }), env);
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get("Cache-Control"), /private, no-store/);
  assert.equal(Buffer.from(await photo.arrayBuffer()).toString("base64"), pic.split(",")[1]);
});

function legacyCloset() {
  const env = mock(),
    id = crypto.randomUUID(),
    revision = crypto.randomUUID();
  const old = { id, slot: 1, name: "Legacy jacket", created: 1670000000000 };
  env.put("index.json", JSON.stringify({ items: [{ ...old, revision }] }));
  const prefix = id + "/" + revision + "/";
  for (const [key, data] of Object.entries({ source, thumb: pic, cutout: pic }))
    env.put(prefix + key, Buffer.from(data.split(",")[1], "base64"), data.slice(5, data.indexOf(";")));
  return { env, id, prefix, old: { ...old, wardrobe: "both" } };
}

test("migration preserves identity and legacy bytes until explicit purge, and never exposes private keys", async () => {
  const { env, id, prefix, old } = legacyCloset();
  const item = { ...old, fitted: true };
  assert.deepEqual(await list(env), [{ ...old, fitted: false }]);
  for (const variant of ["thumb", "source", "cutout"])
    assert.equal((await get(env, "/" + id + "/" + variant)).status, 200);
  assert.equal((await get(env, "/" + id + "/fitted")).status, 404);
  assert.equal((await purge(env, id)).status, 409);
  assert.equal((await fit(env, crypto.randomUUID())).status, 404);
  assert.equal((await post(env, { ...piece(), id })).status, 409);
  assert.deepEqual(await (await fit(env, id)).json(), { item });
  assert.deepEqual(await list(env), [item]);
  assert.equal(env.objects.size, 6);
  for (const variant of ["thumb", "source", "cutout"]) assert(env.objects.has(prefix + variant));
  assert.equal(env.calls.filter((call) => call.method === "DELETE").length, 0);
  assert.equal((await get(env, "/" + id + "/thumb")).headers.get("Content-Type"), "image/webp");
  assert.equal((await get(env, "/" + id + "/fitted")).status, 200);
  for (const variant of ["source", "cutout"])
    assert.equal((await get(env, "/" + id + "/" + variant)).status, 404);
  assert.equal((await fit(env, id)).status, 200);
  assert.equal(env.objects.size, 6);
  assert.equal((await purge(env, id)).status, 204);
  assert.equal((await purge(env, id)).status, 204);
  const deleted = env.calls
    .filter((call) => call.method === "DELETE")
    .map((c) => c.key)
    .sort();
  assert.deepEqual(
    deleted,
    ["cutout", "source", "thumb"].map((key) => prefix + key),
  );
  assert.equal(env.objects.size, 3);
  assert.deepEqual(await list(env), [item]);
  for (const variant of ["source", "cutout"])
    assert.equal((await get(env, "/" + id + "/" + variant)).status, 404);
  for (const variant of ["thumb", "fitted"])
    assert.equal((await get(env, "/" + id + "/" + variant)).status, 200);
});

test("failed migration leaves legacy images intact and readable, then succeeds on retry", async () => {
  for (const suffix of ["/fitted", "/thumb", "index.json"]) {
    const { env, id, prefix, old } = legacyCloset();
    env.fault = ({ method, key }) =>
      method === "PUT" && key.endsWith(suffix) ? new Response("private details", { status: 503 }) : null;
    const res = await fit(env, id);
    assert.equal(res.status, 502);
    assert.equal(await res.text(), "");
    assert.deepEqual(await list(env), [{ ...old, fitted: false }]);
    assert.equal(env.objects.size, 4);
    for (const variant of ["thumb", "cutout", "source"]) {
      assert(env.objects.has(prefix + variant));
      assert.equal((await get(env, "/" + id + "/" + variant)).status, 200);
    }
    env.fault = undefined;
    assert.equal((await fit(env, id)).status, 200);
    assert.equal(env.objects.size, 6);
  }
});

test("concurrent fits and purges preserve a single fitted revision and unrelated uploads", async () => {
  const { env, id, old } = legacyCloset();
  const p = piece(),
    q = piece();
  const responses = await Promise.all([fit(env, id), post(env, p), fit(env, id)]);
  for (const r of responses) assert.equal(r.status, 200);
  assert.equal(env.objects.size, 8);
  assert.deepEqual((await list(env)).at(-1), { ...old, fitted: true });
  const [a, b, c] = await Promise.all([purge(env, id), post(env, q), purge(env, id)]);
  assert.deepEqual([a.status, b.status, c.status], [204, 200, 204]);
  assert.equal(env.objects.size, 7);
  assert.deepEqual(new Set((await list(env)).map((i) => i.id)), new Set([id, p.id, q.id]));
  for (const variant of ["thumb", "fitted"])
    assert.equal((await get(env, "/" + id + "/" + variant)).status, 200);
  assert.equal((await purge(env, p.id)).status, 204);
  assert.equal(env.objects.size, 7);
});

test("purge refuses missing replacements, keeps progress on interrupted cleanup and never removes the new pair", async () => {
  for (const failure of ["HEAD", "DELETE", "PUT"]) {
    const { env, id, prefix } = legacyCloset();
    assert.equal((await fit(env, id)).status, 200);
    env.fault = ({ method, key }) =>
      method === failure && (method !== "DELETE" || key === prefix + "source")
        ? new Response("private S3 diagnostic", { status: 503 })
        : null;
    const res = await purge(env, id);
    assert.equal(res.status, 502);
    assert.equal(await res.text(), "");
    if (failure === "HEAD") assert.equal(env.objects.size, 6);
    if (failure === "DELETE") assert(env.objects.has(prefix + "source"));
    for (const variant of ["thumb", "fitted"])
      assert.equal((await get(env, "/" + id + "/" + variant)).status, 200);
    env.fault = undefined;
    assert.equal((await purge(env, id)).status, 204);
    assert.equal(env.objects.size, 3);
    assert.equal((await get(env, "/" + id + "/source")).status, 404);
    assert.equal((await get(env, "/" + id + "/cutout")).status, 404);
  }
});

test("deletion handles legacy garments, migrated pairs and interrupted predecessor cleanup", async () => {
  for (const stage of ["legacy", "migrated", "purged"]) {
    const { env, id, prefix } = legacyCloset();
    if (stage !== "legacy") assert.equal((await fit(env, id)).status, 200);
    if (stage === "purged") assert.equal((await purge(env, id)).status, 204);
    if (stage === "migrated") {
      env.fault = ({ key, method }) =>
        method === "DELETE" && key === prefix + "source" ? new Response(null, { status: 503 }) : null;
      assert.equal((await drop(env, id)).status, 502);
      assert.deepEqual(await list(env), []);
      assert.equal(env.objects.size, 2);
      env.fault = undefined;
    }
    assert.equal((await drop(env, id)).status, 204);
    assert.equal((await drop(env, id)).status, 204);
    assert.equal(env.objects.size, 1);
    assert.deepEqual(await list(env), []);
  }
});

test("glasses and handbags stay independent of the original six slots across both wardrobes", async () => {
  const env = mock();
  const names = ["Hat", "Tee", "Jacket", "Skirt", "Socks", "Loafers", "Glasses", "Handbag"];
  const pieces = names.map((name, slot) => ({ ...piece(), name, slot }));
  for (const p of pieces) {
    const profile = p.slot % 2 ? "two" : "one";
    const response = await post(env, p, "", {}, profile);
    assert.equal(response.status, 200);
    const { item } = await response.json();
    assert.equal(item.slot, p.slot);
    assert.equal(item.wardrobe, profile === "one" ? "studio" : "muse");
  }
  const glasses = pieces[6],
    bag = pieces[7];
  assert.equal((await move(env, glasses.id, "both", "studio", "two")).status, 200);
  assert.equal((await move(env, bag.id, "studio", "muse", "one")).status, 200);
  for (const profile of ["one", "two"]) {
    const items = (await list(env, profile)).sort((a, b) => a.slot - b.slot);
    assert.deepEqual(
      items.map((item) => item.id),
      pieces.map((p) => p.id),
    );
    assert.deepEqual(
      items.map((item) => item.slot),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    assert.equal(items[6].wardrobe, "both");
    assert.equal(items[7].wardrobe, "studio");
    for (const p of [glasses, bag])
      assert.equal((await get(env, "/" + p.id + "/fitted", profile)).status, 200);
  }
});

test("sessions default to their own wardrobes and either profile can see, reassign or remove any item", async () => {
  const env = mock(),
    a = piece(),
    b = piece(),
    c = { ...piece(), wardrobe: "both" },
    d = { ...piece(), wardrobe: "muse" };
  for (const [p, profile, wardrobe] of [
    [a, "one", "studio"],
    [b, "two", "muse"],
    [c, "two", "both"],
    [d, "one", "muse"],
  ]) {
    const res = await post(env, p, "", {}, profile);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).item.wardrobe, wardrobe);
  }
  const all = await list(env, "one");
  assert.deepEqual(await list(env, "two"), all);
  assert.equal(all.length, 4);
  assert.equal((await get(env, "/" + a.id + "/fitted", "two")).status, 200);
  assert.equal((await get(env, "/" + b.id + "/thumb", "one")).status, 200);
  const start = env.calls.length;
  const item = all.find((x) => x.id === a.id);
  const expected = { item: { ...item, wardrobe: "muse" } };
  assert.deepEqual(await (await move(env, a.id, "muse", "studio", "two")).json(), expected);
  assert.deepEqual(await (await move(env, a.id, "muse", "studio", "one")).json(), expected);
  assert.equal((await move(env, a.id, "both", "studio")).status, 409);
  assert(env.calls.slice(start).every((c) => c.key === "index.json"));
  assert.equal(env.calls.slice(start).filter((c) => c.method === "PUT").length, 1);
  assert.equal((await post(env, {}, "/" + b.id + "/delete", {}, "one")).status, 204);
  assert.equal((await list(env, "two")).length, 3);
  assert.equal((await move(env, b.id, "both", "muse")).status, 404);
});

test("only authenticated, strictly validated metadata changes can reach the catalog", async () => {
  const env = mock(),
    p = piece(),
    path = "/" + p.id + "/wardrobe";
  assert.equal((await get(env, "", "unknown")).status, 401);
  assert.equal((await post(env, p, "", {}, "")).status, 401);
  assert.equal((await get(env, path)).status, 405);
  for (const changes of [
    {},
    { wardrobe: "studio" },
    { previous: "both" },
    { wardrobe: "other", previous: "both" },
    { wardrobe: "muse", previous: "all" },
    { wardrobe: "muse", previous: ["studio"] },
    { wardrobe: "muse", previous: "both", id: p.id },
    { wardrobe: "studio", previous: null },
  ])
    assert.equal((await post(env, changes, path)).status, 400);
  assert.equal((await fit(env, p.id, { thumb, fitted: pic, wardrobe: "both" })).status, 400);
  assert.equal(env.calls.length, 0);
});

test("existing untagged fitted items remain shared without any rewrite on read", async () => {
  const env = mock(),
    p = piece();
  const stored = {
    id: p.id,
    name: p.name,
    slot: p.slot,
    revision: crypto.randomUUID(),
    fitted: true,
    created: 123,
  };
  const raw = JSON.stringify({ items: [stored] });
  env.put("index.json", raw);
  for (const profile of ["one", "two"]) assert.equal((await list(env, profile))[0].wardrobe, "both");
  assert.equal(env.objects.get("index.json").body, raw);
  assert.equal((await move(env, p.id, "studio", "both", "two")).status, 200);
  assert.deepEqual(JSON.parse(env.objects.get("index.json").body).items, [
    { ...stored, wardrobe: "studio" },
  ]);
});

test("an assignment survives concurrent migration and keeps the predecessor for a later purge", async () => {
  const { env, id, old, prefix } = legacyCloset();
  const [migration, assignment] = await Promise.all([fit(env, id), move(env, id, "muse", "both")]);
  assert.equal(migration.status, 200);
  assert.equal(assignment.status, 200);
  assert.deepEqual(await list(env), [{ ...old, fitted: true, wardrobe: "muse" }]);
  assert.equal((await move(env, id, "studio", "muse")).status, 200);
  assert(env.objects.has(prefix + "source"));
  assert.equal((await purge(env, id)).status, 204);
  assert(!env.objects.has(prefix + "source"));
  assert.deepEqual(await list(env), [{ ...old, fitted: true, wardrobe: "studio" }]);
  assert.equal(env.objects.size, 3);
});

test("racing assignments detect stale values and unrelated changes merge without touching media", async () => {
  const env = mock(),
    a = piece(),
    b = piece();
  await post(env, a);
  await post(env, b);
  const count = env.calls.length;
  const results = await Promise.all([
    move(env, a.id, "muse", "studio"),
    move(env, a.id, "both", "studio", "two"),
    move(env, b.id, "muse", "studio"),
  ]);
  assert.deepEqual(
    results
      .slice(0, 2)
      .map((r) => r.status)
      .sort(),
    [200, 409],
  );
  assert.equal(results[2].status, 200);
  const winningA = (
    await results
      .slice(0, 2)
      .find((r) => r.ok)
      .json()
  ).item;
  const all = await list(env);
  assert.deepEqual(
    all.find((x) => x.id === a.id),
    winningA,
  );
  assert.equal(all.find((x) => x.id === b.id).wardrobe, "muse");
  assert(env.calls.slice(count).every((c) => c.key === "index.json"));
});

test("a wardrobe request cannot follow a new media revision after a lost index race", async () => {
  const env = mock(),
    p = piece();
  await post(env, p);
  env.fault = ({ method, key }) => {
    if (method === "PUT" && key === "index.json") {
      env.fault = undefined;
      const index = JSON.parse(env.objects.get(key).body);
      index.items[0].revision = crypto.randomUUID();
      env.put(key, JSON.stringify(index));
    }
  };
  assert.equal((await move(env, p.id, "both", "studio")).status, 409);
  assert.equal((await list(env))[0].wardrobe, "studio");
  env.afterWrite = () => {
    throw Error("lost response");
  };
  assert.equal((await move(env, p.id, "muse", "studio")).status, 200);
  assert.equal((await list(env))[0].wardrobe, "muse");
});
