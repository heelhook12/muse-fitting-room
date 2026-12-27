import { fresh, expandSelection, type Library } from "./catalog";

export type Session = {
  profile: string;
  key: CryptoKey | null;
  openai: string;
  fallback: "" | "model" | "backup";
  anthropic: string;
  local: boolean;
};
export async function getSession(): Promise<Session> {
  if (
    (import.meta.env.DEV || import.meta.env.MODE === "demo") &&
    ["127.0.0.1", "localhost"].includes(location.hostname)
  )
    return { profile: "sample", key: null, openai: "", fallback: "", anthropic: "", local: true };
  const res = await fetch("/api/session", { cache: "no-store" });
  if (!res.ok) throw Error("Please sign in again.");
  const { profile, openai, anthropic, fallback = "", locker } = await res.json();
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(locker), (c) => c.charCodeAt(0)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  return { profile, key, openai, anthropic, fallback, local: false };
}
let db: Promise<IDBDatabase> | undefined;
function store(mode: IDBTransactionMode) {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("muse-dressing-room", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("closets");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return db.then((d) => d.transaction("closets", mode).objectStore("closets"));
}

// Stock swipes update only the selection. Photos are not re-encoded on every gesture.
let previous: Library | undefined;
async function encode(s: Session, value: unknown) {
  if (!s.key) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return {
    iv,
    data: await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      s.key,
      new TextEncoder().encode(JSON.stringify(value)),
    ),
  };
}
async function decode(s: Session, value: any) {
  if (!s.key || !value) return value;
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: value.iv }, s.key, value.data);
  return JSON.parse(new TextDecoder().decode(bytes));
}
export async function readLibrary(s: Session): Promise<Library> {
  const db = await store("readonly");
  const read = (key: string) =>
    new Promise<unknown>((resolve, reject) => {
      const r = db.get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).then((v) => decode(s, v));
  const [data, selection] = await Promise.all([read(s.profile), read(s.profile + ":selection")]);
  const library = { ...fresh, ...data, ...selection };
  library.ids = expandSelection(library.ids);
  if (library.otherOutfit) library.otherOutfit.ids = expandSelection(library.otherOutfit.ids);
  for (const look of library.looks) look.ids = expandSelection(look.ids);
  if (data) previous = library;
  return library;
}
export async function saveLibrary(s: Session, value: Library) {
  const { ids, topStyle, closure, socksStyle, bagStyle, selected, wearer, otherOutfit, ...rest } = value;
  const changed =
    !previous ||
    rest.photo !== previous.photo ||
    rest.modelId !== previous.modelId ||
    rest.personal !== previous.personal ||
    rest.mine !== previous.mine ||
    rest.fits !== previous.fits ||
    rest.looks !== previous.looks;
  const record = changed ? await encode(s, rest) : undefined;
  const current = await encode(s, {
    ids,
    topStyle,
    closure,
    socksStyle,
    bagStyle,
    selected,
    wearer,
    otherOutfit,
  });
  const db = await store("readwrite");
  await new Promise<void>((resolve, reject) => {
    db.transaction.oncomplete = () => resolve();
    db.transaction.onabort = () => reject(db.transaction.error);
    if (changed) db.put(record, s.profile);
    db.put(current, s.profile + ":selection");
  });
  previous = value;
}
