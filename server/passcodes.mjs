import { storage } from "./closet.mjs";

// One shared failure counter across both profiles and all Worker instances.
// This object is reachable only through the private storage binding.
const path = "security/passcodes.json";
const profiles = ["one", "two"];
const quietPeriod = 24 * 60 * 60_000;
const retries = 8;
const clear = { failures: 0, lastFailure: 0, lockedUntil: 0 };
const encode = (value) => new TextEncoder().encode(value);
const unavailable = () => new Error("Passcode storage unavailable");
const valid = (pin) => typeof pin === "string" && pin.length === 4 && /^[0-9]{4}$/.test(pin);

function weak(pin) {
  return "012345678901".includes(pin) || "987654321098".includes(pin) || /^(\d)\1{3}$/.test(pin);
}
export async function resetAfterRecovery(env) {
  const store = storage(env);
  for (let i = 0; i < retries; i++) {
    const { data, etag } = await read(store);
    if (!data.failures || (await write(store, etag, { ...data, ...clear }))) return;
  }
  throw unavailable();
}

async function key(env) {
  if (typeof env.MUSE_SECRET !== "string" || !env.MUSE_SECRET) throw unavailable();
  return crypto.subtle.importKey(
    "raw",
    encode(env.MUSE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
const message = (profile, pin) => encode("pin:" + profile + ":" + pin);
const tag = (signature) => btoa(String.fromCharCode(...new Uint8Array(signature)));

function signature(value) {
  if (value === null) return new Uint8Array(32);
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) throw unavailable();
  const result = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  if (tag(result) !== value) throw unavailable();
  return result;
}

async function matches(secret, pins, pin) {
  // Always run both HMAC verifications, using a dummy tag for an unset PIN.
  const checks = await Promise.all(
    profiles.map((profile) =>
      crypto.subtle.verify("HMAC", secret, signature(pins[profile]), message(profile, pin)),
    ),
  );
  return checks.map((ok, i) => ok && pins[profiles[i]] !== null);
}

function duration(failures) {
  return (failures < 5 ? 0 : failures === 5 ? 15 : failures === 6 ? 30 : 60) * 60_000;
}

async function read(store) {
  const res = await store.request(path);
  // Without ListBucket a missing object may return 403. A positive probe
  // never permits overwriting an existing record: the first write uses '*'.
  if (res.status === 404 || (res.status === 403 && (await store.request("index.json", "HEAD")).ok))
    return { etag: null, data: { pins: { one: null, two: null }, ...clear } };
  const etag = res.headers.get("ETag");
  if (!res.ok || !/^"[^"]+"$/.test(etag) || Number(res.headers.get("Content-Length")) > 4096)
    throw unavailable();
  const data = await res.json();
  const { pins, failures, lastFailure, lockedUntil } = data;
  if (
    !pins ||
    ![failures, lastFailure, lockedUntil].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    (failures === 0 && lastFailure !== 0) ||
    lockedUntil !== (failures < 5 ? 0 : lastFailure + duration(failures))
  )
    throw unavailable();
  for (const profile of profiles) signature(pins[profile]);
  return { etag, data };
}

async function write(store, etag, data) {
  const response = await store.request(
    path,
    "PUT",
    {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      ...(etag ? { "If-Match": etag } : { "If-None-Match": "*" }),
    },
    JSON.stringify(data),
  );
  if (response.status === 409 || response.status === 412) return false;
  if (!response.ok) throw unavailable();
  return true;
}

export async function setPin(env, profile, pin) {
  if (!profiles.includes(profile) || !valid(pin) || weak(pin)) return "invalid";
  try {
    const store = storage(env),
      secret = await key(env);
    const verifier = tag(await crypto.subtle.sign("HMAC", secret, message(profile, pin)));
    for (let attempt = 0; attempt < retries; attempt++) {
      const { etag, data } = await read(store);
      const verified = await matches(secret, data.pins, pin);
      if (verified[profile === "one" ? 1 : 0]) return "conflict";
      if (verified[profiles.indexOf(profile)]) return "ok";
      data.pins[profile] = verifier;
      if (await write(store, etag, data)) return "ok";
    }
  } catch {
    throw unavailable();
  }
  throw unavailable();
}

export async function checkPin(env, pin) {
  if (!valid(pin)) return null;
  try {
    const store = storage(env),
      secret = await key(env);
    for (let attempt = 0; attempt < retries; attempt++) {
      const { etag, data } = await read(store);
      const now = Date.now();
      if (data.failures >= 8) return "recovery";
      if (now < data.lockedUntil) return "limited";
      const [one, two] = await matches(secret, data.pins, pin);
      if (one && two) throw unavailable();
      if (one || two) {
        if (data.failures) {
          if (!(await write(store, etag, { ...data, ...clear }))) continue;
        } else {
          // Linearize a clean login without writing. A concurrent change to
          // the verifier or throttle requires rechecking the latest record.
          const fresh = await store.request(path, "HEAD", { "If-Match": etag });
          if (fresh.status === 412 || fresh.status === 409) continue;
          if (!fresh.ok) throw unavailable();
          if (fresh.headers.get("ETag") !== etag) continue;
        }
        return one ? "one" : "two";
      }
      const failures = now - data.lastFailure >= quietPeriod ? 1 : data.failures + 1;
      const delay = duration(failures);
      const next = { pins: data.pins, failures, lastFailure: now, lockedUntil: delay ? now + delay : 0 };
      if (await write(store, etag, next)) return failures >= 8 ? "recovery" : delay ? "limited" : null;
    }
  } catch {
    throw unavailable();
  }
  throw unavailable();
}
