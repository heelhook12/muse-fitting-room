import { useState } from "react";
import { Check, KeyRound, LockKeyhole, ChevronRight } from "lucide-react";
import { choices, groups, type Wearer, type Piece } from "./catalog";
import { Sheet, Thumb } from "./components";
import { getSession, type Session } from "./vault";

export type Providers = Pick<Session, "openai" | "anthropic" | "fallback">;
const names = { openai: "OpenAI", anthropic: "Anthropic" };
export function fallbackNote(res: Response) {
  switch (res.headers.get("X-Muse-Fallback")) {
    case "backup":
      return "Used your backup OpenAI key.";
    case "model":
      return "Used Image 2.5 Flare.";
    case "openai":
      return "OpenAI provided this suggestion.";
    default:
      return "";
  }
}
export function apiError(input: number | Response) {
  const prefix = typeof input === "number" ? "" : input.headers.get("X-Muse-Fallback");
  return (
    (prefix === "model"
      ? "Image 2.5 Flare also failed. "
      : prefix === "backup"
        ? "The backup key also failed. "
        : prefix === "openai"
          ? "The OpenAI fallback also failed. "
          : "") + errorMessage(input)
  );
}
function errorMessage(input: number | Response) {
  const code = typeof input === "number" ? input : input.status;
  if (typeof input !== "number") {
    const issue = input.headers.get("X-Muse-Issue") || "";
    const delay = Number(input.headers.get("Retry-After"));
    const wait =
      delay > 0 && delay <= 86400
        ? "Try again in " +
          (delay >= 120
            ? Math.ceil(delay / 60) + " minutes"
            : Math.ceil(delay) + (delay === 1 ? " second" : " seconds")) +
          "."
        : "Wait a minute before trying again.";
    if (issue === "muse-rate")
      return "Muse paused requests for this sign-in. Nothing was sent to the AI provider. " + wait;
    if (issue === "openai-photo")
      return "OpenAI declined the request. Check the images selected for this outfit.";
    if (issue === "openai-format")
      return "OpenAI couldn’t read this image. Choose another photo, preferably a JPEG.";
    const [provider, kind] = issue.split("-");
    if (provider === "openai" || provider === "anthropic") {
      const name = names[provider];
      if (kind === "quota")
        return (
          name +
          " reported that this API project has no available quota. Check its billing and spending limit before retrying."
        );
      if (kind === "rate") return name + " is limiting requests. " + wait;
      if (kind === "limit")
        return (
          name +
          " declined this request without specifying which limit was reached. " +
          wait +
          " If it repeats, check the project’s API limits and billing."
        );
      if (kind === "model") return name + " couldn’t find the requested model for this project.";
      if (kind === "key") return name + " didn’t accept this API key. Update it in AI connections.";
      if (kind === "permission")
        return (
          "This API key lacks access to the requested " + name + " model. Check project permissions."
        );
      if (kind === "error")
        return name + " couldn’t complete this request. Check API usage before retrying.";
    }
  }
  if (code === 422) return "Check your API key, model permissions and billing with this provider.";
  if (code === 503) return "Reconnect the provider in AI connections, then try again.";
  if (code === 504)
    return "The image request timed out. Check provider usage before retrying. A retry can incur a second charge.";
  if (code === 401) return "Please sign in again.";
  if (code === 429) return "Request limit reached. Wait a minute before trying again.";
  if (code === 413) return "These photos are too large. Try a smaller photo.";
  return "Couldn’t complete this request. Check your provider access and try again.";
}
export function Keys({
  providers,
  update,
  close,
}: {
  providers: Providers;
  update: (p: Providers) => void;
  close: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [msg, report] = useState("");
  async function store(name: keyof Providers, key: string, enabled = false) {
    setBusy(true);
    setError("");
    report("");
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: name, key: key.trim(), enabled }),
      });
      if (!res.ok)
        throw Error(
          res.status === 422
            ? name === "fallback"
              ? "Enter a different OpenAI key or leave the field empty."
              : "Enter a valid " + names[name] + " API key."
            : apiError(res),
        );
      const next = await getSession();
      if (
        name === "fallback"
          ? next.fallback !== (enabled ? (key.trim() ? "backup" : "model") : "")
          : !!next[name] !== !!key
      )
        throw Error("This browser could not save the key. Please allow cookies.");
      update({ openai: next.openai, anthropic: next.anthropic, fallback: next.fallback });
      if (name === "fallback") {
        report(
          enabled ? "Image fallback enabled." : "Image fallback disabled and any backup key removed.",
        );
        return;
      }
      report(names[name] + (key ? " key saved. It will be checked on first use." : " key removed."));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="AI connections" onClose={close}>
      <p>Use either service or both. API charges apply only when you confirm a request.</p>
      {(["openai", "anthropic"] as const).map((provider) => (
        <form
          key={provider}
          className="connection"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const field = e.currentTarget.querySelector("input");
            if (field) {
              store(provider, field.value);
              field.value = "";
            }
          }}
        >
          <b>{names[provider]}</b>
          <p>
            {provider === "openai"
              ? "Fit new pieces on Muse and generate realistic outfit photos."
              : "Get an outfit suggestion from Claude using just piece names and a style request."}
          </p>
          {providers[provider] ? (
            <div className="keyStatus">
              <span>
                <Check size={17} />{" "}
                {providers[provider] === "device" ? "Key saved" : "Configured on server"}
              </span>
              {providers[provider] === "device" && (
                <button
                  className="link"
                  type="button"
                  disabled={busy}
                  onClick={() => store(provider, "")}
                >
                  Remove
                </button>
              )}
            </div>
          ) : (
            <div className="keyEntry">
              <input
                aria-label={names[provider] + " API key"}
                placeholder={names[provider] + " API key"}
                autoComplete="off"
                type="password"
                required
                maxLength={700}
              />
              <button disabled={busy} className="outline">
                Save
              </button>
            </div>
          )}
        </form>
      ))}
      {providers.openai === "device" && (
        <form
          className="connection"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const field = e.currentTarget.querySelector("input");
            store("fallback", field?.value || "", true);
            if (field) field.value = "";
          }}
        >
          <b>Image fallback</b>
          <p>
            Try once more if OpenAI reports a rate limit, an unavailable model, an invalid key or
            exhausted quota. A successful fallback can incur API charges. Muse never retries a timeout.
          </p>
          {providers.fallback ? (
            <div className="keyStatus">
              <span>
                <Check size={17} />
                {providers.fallback === "backup" ? "Backup key + Image 2.5" : "Image 2.5 only"}
              </span>
              <button
                className="link"
                type="button"
                disabled={busy}
                onClick={() => store("fallback", "", false)}
              >
                Turn off
              </button>
            </div>
          ) : (
            <>
              <p>
                Image 2.5 Flare can take over if the main model is unavailable or rate limited. For
                billing or key errors, add a different OpenAI key with available quota.
              </p>
              <div className="keyEntry">
                <input
                  autoComplete="off"
                  type="password"
                  aria-label="Backup OpenAI API key"
                  placeholder="Optional backup OpenAI key"
                  maxLength={700}
                />
                <button className="outline" disabled={busy}>
                  Enable
                </button>
              </div>
            </>
          )}
        </form>
      )}
      {msg && <p role="status">{msg}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        <LockKeyhole size={15} /> Your private server encrypts these keys in browser cookies for up to 14
        days. Sign out to remove them. Your provider processes the data you choose to send.
      </p>
      <button className="primary block" onClick={close} disabled={busy}>
        Done
      </button>
    </Sheet>
  );
}
export function Studio({
  wearer,
  providers,
  mine,
  keys,
  close,
  render,
  accept,
}: {
  providers: Providers;
  wearer: Wearer;
  mine: Piece[];
  keys: () => void;
  close: () => void;
  render: () => void;
  accept: (p: string[]) => void;
}) {
  const [allowBackup, allow] = useState(false);
  const [idea, setIdea] = useState(""),
    [result, show] = useState<{ pieces: Piece[]; reason: string; via: string }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function suggest() {
    setBusy(true);
    setError("");
    const list = groups.map((_, i) => {
      const options = choices(mine, i, wearer);
      return options.length > 150 && options.at(-1)?.index === 4
        ? [...options.slice(0, 149), options.at(-1)!]
        : options.slice(0, 150);
    });
    try {
      const res = await fetch("/api/suggest", {
        method: "POST",
        headers: { "X-Muse-Style": "confirm", "Content-Type": "application/json" },
        body: JSON.stringify({
          items: list.map((group) => group.map((p) => p.name)),
          idea,
          fallback: !!providers.openai && allowBackup,
        }),
      });
      if (!res.ok) throw Error(apiError(res));
      const data = await res.json();
      show({
        pieces: list.map((group, i) => group[data.indices[i]]),
        reason: data.reason,
        via: fallbackNote(res),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="AI stylist" onClose={close}>
      <div className="connection">
        <b>Realistic try-on</b>
        <p>Turn this outfit into a full-length photo with OpenAI.</p>
        <button className="primary block" onClick={providers.openai ? render : keys} disabled={busy}>
          {providers.openai ? "Review try-on" : "Add OpenAI key"}
        </button>
      </div>
      <div className="connection">
        <b>Style a look</b>
        <p>
          Claude can pick a combination from your closet. Only piece names and your request go to
          Anthropic. API charges apply.
        </p>
        {result ? (
          <>
            <div className="strip">
              {result.pieces.map((p) => (
                <Thumb key={p.id} piece={p} />
              ))}
            </div>
            <p>{result.reason}</p>
            {result.via && <p>{result.via}</p>}
            <button className="outline block" onClick={() => accept(result.pieces.map((p) => p.id))}>
              Try this look
            </button>
          </>
        ) : providers.anthropic ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              suggest();
            }}
          >
            <label className="field">
              Style request
              <input
                maxLength={200}
                value={idea}
                placeholder="Something relaxed with denim"
                onChange={(e) => setIdea(e.target.value)}
              />
            </label>
            {providers.openai && (
              <label className="allowFallback">
                <input type="checkbox" checked={allowBackup} onChange={(e) => allow(e.target.checked)} />
                If Claude rejects the request, let OpenAI use the same names and request once. API
                charges apply.
              </label>
            )}
            <button className="outline block" disabled={busy}>
              {busy ? "Styling…" : "Send names & suggest"}
            </button>
          </form>
        ) : (
          <button className="outline block" disabled={busy} onClick={keys}>
            Add Anthropic key
          </button>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <button className="accountRow" disabled={busy} onClick={keys}>
        <KeyRound />
        Manage API keys
        <ChevronRight />
      </button>
    </Sheet>
  );
}
