import { storage } from "./closet.mjs";

// The Worker checks the session and request origin before entering this handler.
// Both authorized profiles share these two approved portraits.
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const empty = (status) => new Response(null, { status, headers: privateHeaders });
const json = (value) => Response.json(value, { headers: privateHeaders });
const validRevision = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const key = (slot) => "models/" + slot;
const maxSize = 8_000_000;
const revisionHeader = "x-amz-meta-revision";
const typeHeader = "x-amz-meta-media-type";

// Without ListBucket, S3 can represent a missing key as Forbidden. Validate
// access to the known private index before treating that as an empty slot.
function lookup(store) {
  let probe;
  return async (slot, method = "HEAD") => {
    const res = await store.request(key(slot), method);
    if (res.status === 404) return null;
    if (res.status === 403) {
      probe ??= store.request("index.json", "HEAD");
      if ((await probe).ok) return null;
    }
    const revision = res.headers.get(revisionHeader);
    const type = res.headers.get(typeHeader);
    if (
      !res.ok ||
      !validRevision(revision) ||
      !["image/jpeg", "image/png", "image/webp"].includes(type)
    ) {
      if (res.ok) await res.body?.cancel();
      throw empty(502);
    }
    return { res, revision, type };
  };
}

async function portrait(find, slot, revision) {
  // Read the object and its metadata together. A concurrent replacement can
  // never return the newer picture under a stale URL.
  const found = await find(slot, "GET");
  if (!found) return empty(404);
  const { res, type } = found;
  if (found.revision !== revision) {
    await res.body?.cancel();
    return empty(404);
  }
  if (Number(res.headers.get("Content-Length")) > maxSize + revision.length) {
    await res.body?.cancel();
    throw empty(502);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (
    bytes.length <= revision.length ||
    bytes.length > maxSize + revision.length ||
    new TextDecoder().decode(bytes.subarray(0, revision.length)) !== revision
  )
    throw empty(502);
  return new Response(bytes.subarray(revision.length), {
    headers: { ...privateHeaders, "Content-Type": type },
  });
}

export async function models(req, env, profile) {
  try {
    if (profile !== "one" && profile !== "two") return empty(401);
    if (req.method !== "GET") return empty(405);
    const path = new URL(req.url).pathname;
    if (path === "/api/models") {
      const find = lookup(storage(env));
      const items = await Promise.all(
        [0, 1].map(async (slot) => {
          const active = await find(slot);
          return active && { slot, revision: active.revision };
        }),
      );
      return json({ items: items.filter(Boolean) });
    }
    const route = /^\/api\/models\/([01])\/([^/]+)$/.exec(path);
    if (!route || !validRevision(route[2])) return empty(404);
    return await portrait(lookup(storage(env)), Number(route[1]), route[2]);
  } catch (error) {
    return error instanceof Response ? error : empty(502);
  }
}
