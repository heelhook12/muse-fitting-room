import { closet } from "./closet.mjs";
import { models } from "./models.mjs";
import { aiFailure, getProvider, clearKeys, updateProvider, suggest } from "./stylist.mjs";
import { render } from "./render.mjs";
import { checkPin, setPin, resetAfterRecovery } from "./passcodes.mjs";
import { loginPage, passcodeScript } from "./login.mjs";

const ttl = 60 * 60 * 24 * 14;
const cookie = "__Host-muse";
const encode = (s) => new TextEncoder().encode(s);
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const url64 = (b) => b64(b).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const profiles = ["one", "two"];
const hmac = (raw) =>
  crypto.subtle.importKey("raw", encode(raw), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
async function sign(key, text) {
  return crypto.subtle.sign("HMAC", await hmac(key), encode(text));
}
function from64(str) {
  return Uint8Array.from(atob(str.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
async function identity(req, secret) {
  const str =
    req.headers
      .get("Cookie")
      ?.split(/;\s*/)
      .find((part) => part.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) || "";
  const [profile, time, signature, ...extra] = str.split(".");
  if (
    extra.length ||
    !profiles.includes(profile) ||
    !/^\d{10}$/.test(time) ||
    Date.now() >= Number(time) * 1000 ||
    !/^[\w-]{43}$/.test(signature)
  )
    return;
  if (
    await crypto.subtle.verify(
      "HMAC",
      await hmac(secret),
      from64(signature),
      encode("session:" + profile + "." + time),
    )
  )
    return profile;
}
function sessionCookie(val, age = ttl) {
  return cookie + "=" + val + "; Max-Age=" + age + "; Path=/; Secure; HttpOnly; SameSite=Lax";
}
function secure(r) {
  const out = new Response(r.body, r);
  const set = (k, v) => out.headers.set(k, v);
  set("Cache-Control", "private, no-store");
  set("X-Robots-Tag", "noindex, nofollow, noarchive");
  set("X-Content-Type-Options", "nosniff");
  set("X-Frame-Options", "DENY");
  set("Referrer-Policy", "same-origin");
  set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  set("Strict-Transport-Security", "max-age=31536000");
  set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  return out;
}
function login(message = "", status = 200) {
  return new Response(loginPage(message), {
    status,
    headers: { "Content-Type": "text/html;charset=UTF-8" },
  });
}
const redirect = (value) =>
  new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": value } });
const fail = (status) => new Response(null, { status });
async function recoveryProfile(key, code) {
  if (typeof code !== "string" || !/^[\w-]{43}$/.test(code)) return;
  const signer = await hmac(key);
  const checks = await Promise.all(
    profiles.map((p) => crypto.subtle.verify("HMAC", signer, from64(code), encode("access:" + p))),
  );
  return profiles[checks.indexOf(true)];
}
async function route(req, env) {
  const { pathname, origin, protocol } = new URL(req.url);
  if (protocol !== "https:" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    return fail(403);
  if (!env.MUSE_SECRET || env.MUSE_SECRET.length < 40) return fail(503);
  const key = env.MUSE_SECRET;
  const post = req.method === "POST";
  if (post && req.headers.get("Origin") !== origin) return fail(403);
  if (req.method === "GET" && pathname === "/passcode.js")
    return new Response(passcodeScript, {
      headers: { "Content-Type": "text/javascript;charset=utf-8" },
    });
  if (post && pathname === "/logout") {
    const response = redirect(sessionCookie("", 0));
    clearKeys(response.headers);
    return response;
  }
  if (post && pathname === "/login") {
    if (!(await env.LOGIN_LIMIT.limit({ key: req.headers.get("CF-Connecting-IP") || "local" })).success)
      return login("Wait a minute before trying again.", 429);
    if (
      !req.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded") ||
      Number(req.headers.get("Content-Length") ?? 1000) > 512
    )
      return fail(400);
    const code = (new URLSearchParams(await req.text()).get("code") || "").trim();
    let user;
    if (/^\d{4}$/.test(code)) {
      try {
        user = await checkPin(env, code);
      } catch {
        return login("Couldn’t check the passcode. Try your recovery code.", 503);
      }
      if (user === "limited") return login("Too many guesses. Try later or use a recovery code.", 429);
      if (user === "recovery")
        return login("Passcodes are locked. Sign in with a recovery code to unlock them.", 429);
    } else {
      user = await recoveryProfile(key, code);
      if (user && env.WARDROBE) await resetAfterRecovery(env).catch(() => {});
    }
    if (!profiles.includes(user)) return login("That code didn’t match. Please try again.", 401);
    const data = user + "." + (Math.floor(Date.now() / 1000) + ttl);
    return redirect(sessionCookie(data + "." + url64(await sign(key, "session:" + data))));
  }
  const profile = await identity(req, key);
  if (!profile) return pathname === "/" && req.method === "GET" ? login() : fail(401);
  if (post && pathname === "/api/passcode") {
    if (
      req.headers.get("Content-Type") !== "application/json" ||
      Number(req.headers.get("Content-Length") || Infinity) > 512
    )
      return fail(400);
    if (!(await env.LOGIN_LIMIT.limit({ key: "change:" + profile })).success) return fail(429);
    const auth = await req.json().catch(() => null);
    if (!auth || (await recoveryProfile(key, auth.recovery)) !== profile) return fail(403);
    const result = await setPin(env, profile, auth.pin);
    return fail(result === "ok" ? 204 : result === "conflict" ? 409 : 400);
  }
  if (pathname === "/api/closet" || pathname.startsWith("/api/closet/")) {
    if (req.method !== "GET" && !post) return fail(405);
    return closet(req, env, profile);
  }
  if (pathname === "/api/models" || pathname.startsWith("/api/models/"))
    return models(req, env, profile);
  // Old browser tabs must never stage a photo or incur a generation charge.
  if (pathname === "/api/portrait" || pathname.startsWith("/api/portrait/")) return fail(404);
  if (post && pathname === "/api/keys") return updateProvider(req, env, profile);
  if (post && ["/api/render", "/api/suggest"].includes(pathname)) {
    const image = pathname !== "/api/suggest";
    const provider = await getProvider(req, env, profile, image ? "openai" : "anthropic");
    const { key } = provider;
    if (!key) return fail(503);
    if (!(await env.RENDER_LIMIT.limit({ key: profile })).success)
      return aiFailure(429, "muse-rate", 60);
    return image
      ? render(req, key, provider)
      : suggest(req, key, (await getProvider(req, env, profile, "openai")).key);
  }
  if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
  if (pathname === "/api/session") {
    const openai = await getProvider(req, env, profile, "openai");
    return Response.json({
      profile,
      openai: openai.origin,
      fallback: openai.fallback ? (openai.backup ? "backup" : "model") : "",
      anthropic: (await getProvider(req, env, profile, "anthropic")).origin,
      locker: b64(await sign(key, "locker:" + profile)),
    });
  }
  const headers = new Headers(req.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  return env.ASSETS.fetch(new Request(req, { headers }));
}
export default {
  async fetch(req, env) {
    try {
      return secure(await route(req, env));
    } catch {
      return secure(fail(500));
    }
  },
};
