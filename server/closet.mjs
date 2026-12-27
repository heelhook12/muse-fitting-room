// Called only after the Worker has checked the session and the POST origin.
// WARDROBE supplies short-lived AWS authorization. Never forward visitor headers.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const legacy = ["thumb", "cutout", "source"];
const fitted = ["thumb", "fitted"];
const variants = (entry) => (entry.fitted ? fitted : legacy);
const privacy = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const indexKey = "index.json";
const attempts = 6;
const json = (value) => Response.json(value, { headers: privacy });
const empty = (status) => new Response(null, { status, headers: privacy });
const validId = (value) => typeof value === "string" && uuid.test(value);
const validWardrobe = (value) => ["studio", "muse", "both"].includes(value);
// Untagged items predate the separate wardrobes and were shared.
const metadata = ({ id, slot, name, created, fitted, wardrobe = "both" }) => ({
  id,
  slot,
  name,
  created,
  fitted: fitted === true,
  wardrobe,
});
const keyFor = ({ id, revision }, variant) => id + "/" + revision + "/" + variant;

// The revision and its optional predecessor are internal to the private index.
function validStorage({ revision, fitted, previous }) {
  return (
    validId(revision) &&
    (fitted === undefined || typeof fitted === "boolean") &&
    (previous === undefined || (fitted === true && validId(previous) && previous !== revision))
  );
}

function validFields({ id, slot, name, wardrobe = "both" }) {
  return (
    validId(id) &&
    validWardrobe(wardrobe) &&
    Number.isInteger(slot) &&
    slot >= 0 &&
    slot <= 7 &&
    typeof name === "string" &&
    name.length <= 45 &&
    name.trim().length > 0 &&
    !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)
  );
}

export function image(url, limit) {
  if (typeof url !== "string") return;
  const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url);
  if (!prefix) return;
  const content = url.slice(prefix[0].length);
  if (content.length > Math.ceil(limit / 3) * 4) throw empty(413);
  if (content.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(content)) return;
  const raw = atob(content);
  if (raw.length > limit) throw empty(413);
  const type = prefix[1];
  const matches =
    type === "image/png"
      ? raw.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") && raw.endsWith("IEND\xaeB\x60\x82")
      : type === "image/jpeg"
        ? raw.startsWith("\xff\xd8\xff") && raw.endsWith("\xff\xd9")
        : raw.startsWith("RIFF") && /^WEBPVP8[ XL]/.test(raw.slice(8, 16));
  if (!matches) return;
  const body = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) body[i] = raw.charCodeAt(i);
  if (type === "image/webp" && new DataView(body.buffer).getUint32(4, true) !== body.length - 8) return;
  return { type, body };
}

export async function payload(req, limit) {
  if (req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw empty(415);
  const length = req.headers.get("Content-Length");
  if (length === null) throw empty(411);
  if (!/^[1-9]\d*$/.test(length)) throw empty(400);
  if (Number(length) > limit) throw empty(413);
  try {
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength !== Number(length)) throw Error();
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
    return body;
  } catch {
    throw empty(400);
  }
}

export function storage(env) {
  const bucket = env.S3_BUCKET;
  if (
    !env.WARDROBE?.fetch ||
    typeof bucket !== "string" ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)
  )
    throw empty(503);
  const base = "https://" + bucket + ".s3.us-east-1.amazonaws.com/closet/";
  return {
    base,
    async request(key, method = "GET", headers = {}, body) {
      try {
        const response = await env.WARDROBE.fetch(base + key, {
          method,
          redirect: "manual",
          headers,
          body,
        });
        // Never pass an upstream error body, AWS request details or a redirect to a browser.
        if (method !== "GET" || !response.ok) await response.body?.cancel();
        return response;
      } catch {
        throw empty(502);
      }
    },
  };
}

// An isolate may reuse the parsed metadata only after S3 confirms the ETag.
// This avoids copying a full 10,000-item catalog for every thumbnail.
let cached;
async function read(store) {
  const prior = cached?.base === store.base ? cached : null;
  const res = await store.request(indexKey, "GET", prior ? { "If-None-Match": prior.etag } : {});
  if (res.status === 304 && prior) return prior;
  if (res.status === 404) return { items: new Map(), retiring: new Map() };
  const etag = res.headers.get("ETag");
  if (!res.ok || !etag || Number(res.headers.get("Content-Length")) > 8_000_000) throw empty(502);
  const { items, retiring = [] } = await res.json();
  if (!Array.isArray(items) || !Array.isArray(retiring)) throw empty(502);
  const result = { base: store.base, etag, items: new Map(), retiring: new Map() };
  for (const entry of items) {
    if (
      !validFields(entry) ||
      !validStorage(entry) ||
      !Number.isSafeInteger(entry.created) ||
      result.items.has(entry.id)
    )
      throw empty(502);
    result.items.set(entry.id, entry);
  }
  for (const entry of retiring) {
    if (
      !validId(entry.id) ||
      !validStorage(entry) ||
      result.retiring.has(entry.id) ||
      result.items.has(entry.id)
    )
      throw empty(502);
    result.retiring.set(entry.id, entry);
  }
  cached = result;
  return result;
}

async function commit(store, current, items, retiring) {
  const res = await store.request(
    indexKey,
    "PUT",
    {
      "Content-Type": "application/json",
      ...privacy,
      ...(current.etag ? { "If-Match": current.etag } : { "If-None-Match": "*" }),
    },
    JSON.stringify({ items, retiring }),
  );
  if (res.status === 412 || res.status === 409) return false;
  if (!res.ok) throw empty(502);
  return true;
}

async function removeFiles(store, entry) {
  const results = await Promise.allSettled(
    variants(entry).map((variant) => store.request(keyFor(entry, variant), "DELETE")),
  );
  return results.every((r) => r.status === "fulfilled" && (r.value.ok || r.value.status === 404));
}

async function publish(store, value, migrateId, profile) {
  // Accept exactly the fitted garment and its thumbnail. No original or cutout
  // fields are allowed, even alongside a valid fitted payload.
  const fields = migrateId ? ["fitted", "thumb"] : ["id", "slot", "name", "fitted", "thumb"];
  if (!migrateId && Object.hasOwn(value, "wardrobe")) fields.push("wardrobe");
  if (
    Object.keys(value).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(value, k)) ||
    (!migrateId && !validFields(value))
  )
    throw empty(400);
  const files = [image(value.thumb, 512_000), image(value.fitted, 6_000_000)];
  if (files.some((file) => !file)) throw empty(400);

  let current = await read(store);
  const id = migrateId || value.id;
  const original = current.items.get(id);
  if (migrateId && !original) throw empty(404);
  if (original?.fitted) return json({ item: metadata(original) });
  if (original && !migrateId) throw empty(409);
  if (current.retiring.has(id)) throw empty(409);
  if (!original && current.items.size >= 10_000) throw empty(507);

  // Upload into a fresh prefix. The previous revision stays intact until
  // explicit purge. Rolling back a draft must never touch that revision.
  const draft = { id, revision: crypto.randomUUID(), fitted: true };
  const created = Date.now();
  let discard = true;
  try {
    const uploads = await Promise.allSettled(
      files.map(({ type, body }, i) =>
        store.request(keyFor(draft, fitted[i]), "PUT", { "Content-Type": type, ...privacy }, body),
      ),
    );
    if (uploads.some((r) => r.status === "rejected" || !r.value.ok)) throw empty(502);
    for (let n = 0; n < attempts; n++) {
      const active = current.items.get(id);
      if (active?.fitted && (!original || active.previous === original.revision))
        return json({ item: metadata(active) });
      if (current.retiring.has(id) || active?.revision !== original?.revision) throw empty(409);
      if (!original && current.items.size >= 10_000) throw empty(507);
      // A wardrobe change may have won a concurrent index update during /fit.
      // Rebuild the migrated row from the most recent matching revision.
      const entry = original
        ? { ...metadata(active), ...draft, previous: original.revision }
        : {
            ...draft,
            slot: value.slot,
            name: value.name.trim(),
            created,
            wardrobe: value.wardrobe ?? (profile === "one" ? "studio" : "muse"),
          };
      const items = original
        ? [...current.items.values()].map((old) => (old.id === id ? entry : old))
        : [entry, ...current.items.values()];
      try {
        if (await commit(store, current, items, [...current.retiring.values()])) {
          discard = false;
          return json({ item: metadata(entry) });
        }
      } catch (error) {
        // A dropped response may follow a successful commit. Reconcile before
        // discarding anything. A second storage failure leaves the files safe.
        discard = false;
        const check = await read(store);
        const winner = check.items.get(id);
        if (winner?.revision === draft.revision) return json({ item: metadata(winner) });
        discard = true;
        throw error;
      }
      current = await read(store);
    }
    throw empty(503);
  } finally {
    if (discard) await removeFiles(store, draft);
  }
}

async function changeWardrobe(store, id, value) {
  const { wardrobe, previous } = value;
  if (Object.keys(value).length !== 2 || !validWardrobe(wardrobe) || !validWardrobe(previous))
    return empty(400);
  let revision;
  for (let n = 0; n < attempts; n++) {
    const current = await read(store);
    const active = current.items.get(id);
    if (revision && active?.revision !== revision) return empty(409);
    if (!active) return empty(404);
    revision = active.revision;
    const item = metadata(active);
    if (item.wardrobe === wardrobe) return json({ item });
    if (item.wardrobe !== previous) return empty(409);
    // Only touch the public assignment. Keep S3 keys and any pending purge.
    const updated = { ...active, wardrobe };
    const items = [...current.items.values()].map((entry) => (entry.id === id ? updated : entry));
    try {
      if (await commit(store, current, items, [...current.retiring.values()]))
        return json({ item: metadata(updated) });
    } catch (error) {
      const check = (await read(store)).items.get(id);
      if (check?.revision === revision && check.wardrobe === wardrobe)
        return json({ item: metadata(check) });
      throw error;
    }
  }
  return empty(503);
}

async function purge(store, id) {
  let current = await read(store);
  const entry = current.items.get(id);
  if (!entry) return empty(204);
  if (!entry.fitted) throw empty(409);
  if (!entry.previous) return empty(204);
  // Refuse to remove the legacy copies if either replacement is missing.
  const replacements = await Promise.all(fitted.map((key) => store.request(keyFor(entry, key), "HEAD")));
  if (replacements.some((r) => !r.ok)) throw empty(502);
  if (!(await removeFiles(store, { id, revision: entry.previous }))) throw empty(502);
  // Forget the predecessor only after all three deletes succeed. Repeating the
  // purge after any interruption is safe, including a lost index response.
  for (let n = 0; n < attempts; n++) {
    const active = current.items.get(id);
    if (active?.revision !== entry.revision || active.previous !== entry.previous) return empty(204);
    const { previous, ...clean } = active;
    const items = [...current.items.values()].map((old) => (old.id === id ? clean : old));
    if (await commit(store, current, items, [...current.retiring.values()])) return empty(204);
    current = await read(store);
  }
  throw empty(503);
}

async function remove(store, id) {
  // Hide the piece first and persist just the keys for any outstanding cleanup.
  // A retry after an interrupted delete resumes without touching a later upload.
  let target;
  for (let n = 0; n < attempts; n++) {
    const current = await read(store);
    const entry = current.items.get(id) || current.retiring.get(id);
    if (!entry || (target && entry.revision !== target.revision && entry.previous !== target.revision))
      return empty(204);
    target = { id, revision: entry.revision, fitted: entry.fitted, previous: entry.previous };
    if (
      current.retiring.has(id) ||
      (await commit(
        store,
        current,
        [...current.items.values()].filter((e) => e.id !== id),
        [target, ...current.retiring.values()],
      ))
    ) {
      if (!(await removeFiles(store, target))) throw empty(502);
      if (target.previous && !(await removeFiles(store, { id, revision: target.previous })))
        throw empty(502);
      for (let j = 0; j < attempts; j++) {
        const updated = await read(store);
        if (
          updated.retiring.get(id)?.revision !== target.revision ||
          (await commit(
            store,
            updated,
            [...updated.items.values()],
            [...updated.retiring.values()].filter((e) => e.id !== id),
          ))
        )
          return empty(204);
      }
      break;
    }
  }
  throw empty(503);
}

export async function closet(req, env, profile) {
  try {
    if (profile !== "one" && profile !== "two") return empty(401);
    const path = new URL(req.url).pathname;
    const route =
      /^\/api\/closet(?:\/([^/]+)\/(thumb|fitted|cutout|source|delete|fit|purge|wardrobe))?$/.exec(path);
    if (!route || (route[1] && !validId(route[1]))) return empty(404);
    const [, id, action] = route;
    const store = storage(env);
    if (req.method === "POST") {
      if (!id || action === "fit")
        return await publish(store, await payload(req, 8_700_000), id, profile);
      if (action === "wardrobe") return await changeWardrobe(store, id, await payload(req, 128));
      if (action !== "delete" && action !== "purge") return empty(405);
      if (Object.keys(await payload(req, 128)).length) return empty(400);
      return action === "purge" ? await purge(store, id) : await remove(store, id);
    }
    if (req.method !== "GET" || ["delete", "purge", "fit", "wardrobe"].includes(action))
      return empty(405);
    const { items } = await read(store);
    if (!id)
      return json({ items: [...items.values()].map(metadata).sort((a, b) => b.created - a.created) });
    const entry = items.get(id);
    if (!entry || !variants(entry).includes(action)) return empty(404);
    const res = await store.request(keyFor(entry, action));
    const type = res.headers.get("Content-Type");
    if (!res.ok || !["image/jpeg", "image/webp", "image/png"].includes(type)) return empty(502);
    return new Response(res.body, { headers: { ...privacy, "Content-Type": type } });
  } catch (error) {
    return error instanceof Response ? error : empty(502);
  }
}
