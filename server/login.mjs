const letters = ["", "", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ"];
const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]
  .map(
    (digit) =>
      `<button type="button" data-digit="${digit}" aria-label="${digit}">
    <span>${digit}</span>${digit ? `<small aria-hidden="true">${letters[digit]}</small>` : ""}
  </button>`,
  )
  .join("");

function escapeText(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function loginPage(message = "") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#faf6f0">
<title>Muse · Private sign-in</title>
<style>
:root {
  color-scheme: light;
  --ink: #39281f;
  --muted: #736052;
  --warm: #8b543d;
  --key: clamp(50px, min(20vw, 9.6svh), 77px);
  --row: clamp(9px, 1.7svh, 15px);
}
* { box-sizing: border-box }
[hidden] { display: none !important }
body {
  margin: 0;
  background: radial-gradient(ellipse at 50% 12%, #fffcf8, #f6efe7 95%);
  color: var(--ink);
  font: 16px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
  min-height: 100vh;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: max(18px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right))
           max(14px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
main {
  width: min(100%, 348px);
  text-align: center;
  margin: auto;
}
h1 {
  font: italic clamp(3.5rem, 9.4svh, 5.2rem)/.96 Georgia, "Times New Roman", serif;
  font-weight: 500;
  letter-spacing: -.085em;
  margin: 0;
  padding-right: .08em;
}
h1 span { color: #a86e50 }
h2 {
  margin: 9px 0 clamp(24px, 4.3svh, 37px);
  font: 400 1.46rem/1.25 Georgia, serif;
  letter-spacing: -.029em;
}
button, input { font: inherit; color: inherit }
button {
  background: transparent;
  padding: 0;
  border: none;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
button:focus-visible, input:focus-visible, .ready .passcode:focus-within {
  outline: 2px solid var(--warm);
  outline-offset: 3px;
}
label { display: block; font-size: .94rem; color: var(--muted) }
input, .submit {
  width: 100%;
  padding: 14px 16px;
  margin-top: 12px;
  border-radius: 14px;
  border: 1px solid #d6c8bc;
  background: #fffdf9;
  line-height: 1.35;
  font-size: 1rem;
}
.submit {
  border-color: var(--ink);
  background: var(--ink);
  border-radius: 28px;
  font-weight: 550;
  color: white;
}
#recovery-form label { text-align: left }
#recovery-form { max-width: 320px; margin: 0 auto }
:root:not(.ready) #recovery-form { margin-top: 24px }
#pin { letter-spacing: .35em; text-align: center }
#switch-code {
  color: #704732;
  font-size: .92rem;
  font-weight: 500;
  border-radius: 8px;
  min-height: 46px;
  padding: 0 15px;
  margin-top: clamp(12px, 2svh, 24px);
}
.passcode { position: relative; border-radius: 24px }
.ready .passcode {
  width: min(100%, 222px);
  height: 44px;
  margin: 4px auto clamp(10px, 1.8svh, 19px);
}
.ready #pin {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  margin: 0;
  opacity: 0;
  cursor: text;
}
#dots {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  gap: clamp(13px, 4.4vw, 20px);
  pointer-events: none;
}
#dots span {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.5px solid #886c58;
}
#dots .filled { background: var(--ink); border-color: var(--ink) }
#count {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.keypad {
  display: grid;
  grid-template-columns: repeat(3, var(--key));
  justify-content: center;
  gap: var(--row) clamp(14px, 7vw, 31px);
  font-variant-numeric: tabular-nums;
  -webkit-user-select: none;
  user-select: none;
}
.keypad button {
  width: var(--key);
  height: var(--key);
  border-radius: 50%;
  background: #ece2d8;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
}
.keypad span {
  font-size: clamp(1.5rem, 3.6svh, 1.95rem);
  line-height: 1;
  font-weight: 400;
}
.keypad small {
  color: #594535;
  font-size: .65rem;
  font-weight: 600;
  line-height: 1;
  height: 1em;
  letter-spacing: .16em;
  padding-left: .16em;
}
.keypad [data-digit="0"] { grid-column: 2 }
#erase { background: transparent }
#erase:disabled { opacity: .38 }
@media (hover: hover) {
  .keypad button:enabled:hover, #erase:enabled:hover { background: #e3d2c3 }
  #switch-code:enabled:hover { text-decoration: underline; text-underline-offset: 4px }
}
.keypad button:enabled:active, #erase:enabled:active { background: #dbc3b1; transform: scale(.95) }
#notice, #progress {
  margin: 12px auto 0;
  max-width: 310px;
  font-size: .93rem;
  color: #963a25;
}
#notice:empty { display: none }
#progress { color: var(--muted) }
#progress::before {
  content: "";
  display: inline-block;
  width: .9em;
  height: .9em;
  border: 2px solid #d7c7b7;
  border-top-color: var(--warm);
  border-radius: 50%;
  margin-right: .55em;
  vertical-align: -.2em;
}
@media (prefers-reduced-motion: no-preference) {
  #progress::before { animation: waiting .9s linear infinite }
  @keyframes waiting { to { transform: rotate(360deg) } }
  .keypad button { transition: transform .1s, background .1s }
}
[aria-busy="true"] .keypad, [aria-busy="true"] .submit { opacity: .6 }
@media (min-width: 600px) and (min-height: 640px) {
  body { background: radial-gradient(ellipse at 50% 15%, #faf6ef, #ede1d7) }
  main {
    width: 410px;
    padding: clamp(20px, 3.6svh, 40px) 36px clamp(16px, 2.8svh, 32px);
    background: #fdfaf6;
    border: 1px solid #fffaf4;
    border-radius: 32px;
    box-shadow: 0 22px 72px #5a382514;
  }
}
@media (max-height: 640px) {
  h2 { margin: 6px 0 16px }
  #switch-code { margin-top: 7px }
  .ready .passcode { margin: 1px auto 6px }
}
@media (min-width: 560px) and (max-height: 520px) {
  .ready:not(.recovery) main {
    width: min(100%, 650px);
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-content: center;
    column-gap: 16px;
  }
  .ready:not(.recovery) #pin-form { display: contents }
  .ready:not(.recovery) .keypad {
    grid-column: 2;
    grid-row: 1 / span 5;
    align-self: center;
    column-gap: 18px;
  }
  .ready:not(.recovery) :is(header, .entry, #notice, #progress, #switch-code) { grid-column: 1 }
}
</style>
<script src="/passcode.js" defer></script>
</head>
<body>
<main>
  <header>
    <h1>muse<span>.</span></h1>
    <h2>Private fitting room</h2>
  </header>
  <form id="pin-form" method="post" action="/login">
    <div class="entry">
      <label for="pin">Enter your 4-digit passcode</label>
      <div class="passcode">
        <input id="pin" name="code" type="password" inputmode="numeric" enterkeyhint="go"
          autocomplete="off" minlength="4" maxlength="4" pattern="[0-9]{4}" required
          aria-describedby="notice" autocapitalize="none" autocorrect="off">
        <div id="dots" hidden aria-hidden="true">${"<span></span>".repeat(4)}</div>
        <span id="count" aria-live="polite" aria-atomic="true"></span>
      </div>
      <button class="submit" type="submit">Sign in</button>
    </div>
    <div class="keypad" role="group" aria-label="Passcode keypad" hidden>
      ${keys}
      <button id="erase" type="button" aria-label="Delete digit" disabled>
        <svg viewBox="0 0 28 24" width="28" height="24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M11 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H11a3 3 0 0 1-2-1l-6-7 6-7a3 3 0 0 1 2-1Z"/>
          <path d="m13.5 9 6 6m0-6-6 6"/>
        </svg>
      </button>
    </div>
  </form>
  <form id="recovery-form" method="post" action="/login">
    <label for="code">Recovery code</label>
    <input id="code" type="password" name="code" placeholder="Paste your recovery code"
      required autocomplete="current-password" autocorrect="off" autocapitalize="none"
      maxlength="64" aria-describedby="notice">
    <button class="submit" type="submit">Sign in</button>
  </form>
  <p id="notice" role="alert">${escapeText(message)}</p>
  <p id="progress" role="status" hidden>Signing in…</p>
  <button type="button" id="switch-code" hidden>Use recovery code</button>
</main>
</body>
</html>`;
}

// Serve this as a same-origin script so the login page needs no inline JavaScript.
export const passcodeScript = String.raw`
(() => {
  "use strict";
  const root = document.documentElement;
  const main = document.querySelector("main");
  const pinForm = document.getElementById("pin-form");
  const recovery = document.getElementById("recovery-form");
  const pin = document.getElementById("pin");
  const code = document.getElementById("code");
  const dots = document.getElementById("dots");
  const count = document.getElementById("count");
  const keypad = document.querySelector(".keypad");
  const erase = document.getElementById("erase");
  const toggle = document.getElementById("switch-code");
  const notice = document.getElementById("notice");
  const progress = document.getElementById("progress");
  const submit = pinForm.querySelector(".submit");
  let busy = false;

  function paint() {
    Array.from(dots.children).forEach((dot, i) => dot.classList.toggle("filled", i < pin.value.length));
    count.textContent = pin.value.length + " of 4 digits entered";
    erase.disabled = busy || !pin.value;
  }
  function change(value) {
    if (busy || !recovery.hidden) return;
    notice.textContent = "";
    pin.value = value.replace(/[^0-9]/g, "").slice(0, 4);
    paint();
    if (pin.value.length === 4) {
      if (pinForm.requestSubmit) pinForm.requestSubmit();
      else submit.click();
    }
  }
  function setBusy(next) {
    busy = next;
    main.setAttribute("aria-busy", String(next));
    // Read-only controls still contribute their values to a native form POST.
    pin.readOnly = code.readOnly = next;
    main.querySelectorAll("button").forEach((button) => { button.disabled = next; });
    progress.hidden = !next;
    paint();
  }
  function start(event) {
    if (busy || event.currentTarget.hidden) {
      event.preventDefault();
      return;
    }
    notice.textContent = "";
    setBusy(true);
  }

  pinForm.addEventListener("submit", start);
  recovery.addEventListener("submit", start);
  pin.addEventListener("input", () => change(pin.value));
  pin.addEventListener("invalid", (event) => {
    event.preventDefault();
    notice.textContent = "Enter all four digits.";
  });
  keypad.addEventListener("click", (event) => {
    const key = event.target.closest("button");
    if (!key || key.disabled) return;
    if (key === erase) change(pin.value.slice(0, -1));
    else change(pin.value + key.dataset.digit);
  });
  document.addEventListener("keydown", (event) => {
    if (busy || !recovery.hidden || event.target === pin || event.defaultPrevented ||
        event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      if (!event.repeat) change(pin.value + event.key);
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      change(pin.value.slice(0, -1));
    } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      submit.click();
    }
  });
  document.addEventListener("paste", (event) => {
    if (busy || !recovery.hidden || !event.clipboardData) return;
    event.preventDefault();
    const value = event.clipboardData.getData("text/plain").trim();
    if (!/^[0-9]{4}$/.test(value)) {
      notice.textContent = "Paste a four-digit passcode or select Use recovery code.";
      return;
    }
    change(value);
  });
  toggle.addEventListener("click", () => {
    if (busy) return;
    const useRecovery = recovery.hidden;
    pin.value = code.value = notice.textContent = "";
    pinForm.hidden = useRecovery;
    recovery.hidden = !useRecovery;
    root.classList.toggle("recovery", useRecovery);
    toggle.textContent = useRecovery ? "Use passcode" : "Use recovery code";
    paint();
    if (useRecovery) code.focus();
    else toggle.blur();
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    pin.value = code.value = "";
    setBusy(false);
  });

  root.classList.add("ready");
  recovery.hidden = true;
  submit.hidden = true;
  keypad.hidden = dots.hidden = toggle.hidden = false;
  pin.value = "";
  paint();
})();
`;
