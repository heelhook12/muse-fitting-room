import { useState } from "react";
import { Sheet } from "./components";
export function Passcode({ close, done }: { close: () => void; done: () => void }) {
  const [busy, wait] = useState(false),
    [error, setError] = useState("");
  return (
    <Sheet
      title="Change passcode"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <p>
        Enter the original long recovery code for this sign-in. Choose a unique four-digit passcode for
        Muse. Keep your iPhone unlock code separate.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          const pin = String(form.get("pin"));
          if (pin !== form.get("again")) {
            setError("The two passcodes don’t match.");
            return;
          }
          wait(true);
          setError("");
          try {
            const res = await fetch("/api/passcode", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ pin, recovery: String(form.get("recovery")).trim() }),
            });
            if (res.ok) {
              done();
              return;
            }
            if (res.status === 429) throw Error("Wait a minute, then try again.");
            if (res.status === 403) throw Error("Check the recovery code for this sign-in.");
            if (res.status === 400 || res.status === 409)
              throw Error("Choose a different passcode without obvious patterns.");
            throw Error("Couldn’t confirm the change. Retry or use your recovery code.");
          } catch (e) {
            setError((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <label className="field">
          Recovery code
          <input type="password" name="recovery" autoComplete="off" autoCapitalize="none" required />
        </label>
        {["pin", "again"].map((n, i) => (
          <label key={n} className="field">
            {i ? "Repeat passcode" : "New passcode"}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              name={n}
              required
              pattern="[0-9]{4}"
              maxLength={4}
            />
          </label>
        ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary block" disabled={busy}>
          {busy ? "Saving…" : "Save passcode"}
        </button>
      </form>
    </Sheet>
  );
}
