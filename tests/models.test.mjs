import { test } from "node:test";
import assert from "node:assert/strict";
import { models } from "../server/models.mjs";

const origin = "https://example.org/api/models";
function read(env, path = "", profile = "one", method = "GET") {
  return models(
    new Request(origin + path, { method, headers: { Cookie: "secret", Authorization: "secret" } }),
    env,
    profile,
  );
}

// Simulate already-approved objects. The app has no way to create a fixture
// through its own routes, and the storage double accepts reads only.
function fixture() {
  const objects = new Map(),
    calls = [];
  const env = {
    S3_BUCKET: "test-private-models",
    WARDROBE: {
      async fetch(url, { method, headers: input, redirect }) {
        const key = new URL(url).pathname;
        calls.push({ method, key });
        assert(["GET", "HEAD"].includes(method));
        assert.equal(redirect, "manual");
        const headers = new Headers(input);
        assert(!headers.has("Cookie") && !headers.has("Authorization"));
        if (key === "/closet/index.json") return new Response(null, { status: env.index ?? 200 });
        const item = objects.get(key);
        if (!item) return new Response(null, { status: env.missing ?? 403 });
        return new Response(method === "GET" ? item.bytes : null, { headers: item.headers });
      },
    },
  };
  function seed(slot, type = "image/jpeg") {
    const revision = crypto.randomUUID();
    const bytes = Buffer.concat([Buffer.from(revision), Buffer.from("synthetic-image")]);
    const headers = new Headers({
      "x-amz-meta-revision": revision,
      "x-amz-meta-media-type": type,
      "Cache-Control": "public",
      ETag: '"opaque"',
      "X-Amz-Request-Id": "sensitive",
    });
    objects.set("/closet/models/" + slot, { headers, bytes });
    return { slot, revision };
  }
  return { env, seed, objects, calls };
}

test("both sign-ins can list and read approved portraits with no storage metadata", async () => {
  const { env, seed } = fixture();
  const studio = seed(0),
    muse = seed(1, "image/png");
  for (const profile of ["one", "two"]) {
    assert.deepEqual(await (await read(env, "", profile)).json(), { items: [studio, muse] });
    for (const { slot, revision } of [studio, muse]) {
      const response = await read(env, "/" + slot + "/" + revision, profile);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Content-Type"), slot ? "image/png" : "image/jpeg");
      assert.equal(response.headers.get("Cache-Control"), "private, no-store");
      assert.equal(await response.text(), "synthetic-image");
      for (const h of ["ETag", "X-Amz-Request-Id", "x-amz-meta-revision"])
        assert(!response.headers.has(h));
    }
  }
});
test("legacy writes and invalid routes are rejected before any storage access", async () => {
  const { env, calls } = fixture();
  assert.equal((await read(env, "", "unknown")).status, 401);
  for (const who of ["one", "two"]) {
    for (const path of ["", "/0", "/1", "/0/delete", "/1/delete", "/1/" + crypto.randomUUID()])
      for (const method of ["POST", "PUT", "DELETE", "PATCH"])
        assert.equal((await read(env, path, who, method)).status, 405);
    for (const path of ["/2", "/01", "/0/raw", "/0/fake", "/0/abc/def", "/0/%2F", "/1/delete"])
      assert.equal((await read(env, path, who)).status, 404);
  }
  assert.equal(calls.length, 0);
});
test("empty slots require a successful index check when S3 hides missing objects", async () => {
  const { env, calls, seed } = fixture();
  assert.deepEqual(await (await read(env)).json(), { items: [] });
  assert.equal(calls.filter(({ key }) => key === "/closet/index.json").length, 1);
  env.index = 403;
  assert.equal((await read(env)).status, 502);
  env.missing = 404;
  const current = seed(0);
  assert.deepEqual(await (await read(env)).json(), { items: [current] });
});
test("a refreshed portrait never serves another version or another person's photo", async () => {
  const { env, seed } = fixture();
  const old = seed(0),
    next = seed(0, "image/webp");
  seed(1);
  assert.equal((await read(env, "/0/" + old.revision)).status, 404);
  assert.equal((await read(env, "/1/" + next.revision)).status, 404);
  const current = await read(env, "/0/" + next.revision);
  assert.equal(current.status, 200);
  assert.equal(current.headers.get("Content-Type"), "image/webp");
});
test("invalid metadata, corrupt revision prefixes and oversized portraits fail closed", async () => {
  for (const damage of [
    ({ headers }) => headers.set("x-amz-meta-media-type", "text/html"),
    ({ headers }) => headers.delete("x-amz-meta-revision"),
    ({ headers }) => headers.set("content-length", "9000000"),
    ({ bytes }) => {
      bytes[0] ^= 1;
    },
  ]) {
    const { env, seed, objects } = fixture();
    const { revision } = seed(1);
    damage(objects.get("/closet/models/1"));
    const res = await read(env, "/1/" + revision);
    assert.equal(res.status, 502);
    assert.equal(await res.text(), "");
  }
});
