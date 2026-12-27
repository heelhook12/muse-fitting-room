import { Together, Categories } from "./Together";
import { WardrobePicker } from "./WardrobePicker";
import { movePiece, deletePiece, sharedPiece, uploadPiece, useCloset } from "./closet";
import { Studio, Keys, apiError, fallbackNote, type Providers } from "./ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Cloud,
  CloudOff,
  RefreshCw,
  KeyRound,
  Check,
  ChevronDown,
  ChevronRight,
  Heart,
  Grid2X2,
  LockKeyhole,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Trash2,
  X,
  UsersRound,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { Models } from "./Models";
import { Passcode } from "./Passcode";
import { AddPiece } from "./AddPiece";
import { TopPicker, ClosurePicker, SockPicker, BagPicker } from "./ClosurePicker";
import { Hanger, Thumb, Sheet, Stage, Picker } from "./components";
import {
  groups,
  collection,
  starter,
  fresh,
  choices,
  resolve,
  available,
  outfit,
  styled,
  tryOnKey,
  bagStyles,
  wardrobeNames,
  type Wearer,
  type Wardrobe,
  type Outfit,
  type Library,
  type Piece,
  type Look,
} from "./catalog";
import { getSession, readLibrary, saveLibrary, type Session } from "./vault";
import { paint, reference, load, canvas } from "./studio";
import "./style.css";
import "./shared.css";

type Modal =
  | "ai"
  | "keys"
  | "save"
  | "choose"
  | "add"
  | "photo"
  | "wardrobe"
  | "deletePiece"
  | "look"
  | "removePhoto"
  | "deleteLook"
  | "render"
  | "clear"
  | "account"
  | "passcode"
  | null;
const nav = ["Fitting room", "Closet", "Lookbook"];
const icons = [<Hanger />, <Grid2X2 />, <Heart />];
const pageSize = 48;

function App({ session, initial }: { session: Session; initial: Library }) {
  const [providers, update] = useState<Providers>({
    openai: session.openai,
    fallback: session.fallback,
    anthropic: session.anthropic,
  });
  const [data, setData] = useState(initial);
  const { ids, looks, personal, topStyle, closure, socksStyle, bagStyle = 0 } = data;
  const signedIn: Wearer = session.profile === "one" ? "studio" : "muse";
  const [editing, editWardrobe] = useState<Piece>();
  const [assignment, assign] = useState<Wardrobe>("both");
  const [page, setPage] = useState(0),
    [active, setActive] = useState(2),
    [filter, setFilter] = useState(-1),
    [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(false),
    [modal, setModal] = useState<Modal>(null),
    [message, notify] = useState(""),
    [warning, warn] = useState("");
  const [toRemove, remove] = useState<Piece>(),
    [look, view] = useState<Look>(),
    [name, setName] = useState("");
  const [models, setModels] = useState<{ slot: number; revision: string }[]>([]);
  const [modelError, modelWarning] = useState("");
  const refreshId = useRef(0);
  const [busy, working] = useState(false),
    [aiPhoto, rendered] = useState(""),
    [failed, fail] = useState("");
  const [history, undoStack] = useState<Outfit[]>([]);
  const [paired, pair] = useState(false);
  const [trials, remember] = useState<Partial<Record<Wearer, { key: string; image: string }>>>({});
  const [returnTo, setReturnTo] = useState<Modal>("ai");
  const [limit, setLimit] = useState(pageSize);
  const shared = !session.local;
  const closet = useCloset(
    session.local,
    modal === "wardrobe" ||
      modal === "deletePiece" ||
      modal === "add" ||
      modal === "render" ||
      modal === "save",
  );
  const byPerson = (who: Wearer) => models.find((m) => m.slot === (who === "studio" ? 0 : 1));
  const pairedModel = (who: Wearer) => byPerson(who)?.revision ?? who;
  const requested = data.wearer ?? signedIn;
  const picked = data.selected ?? (personal && data.photo ? "local" : "");
  const selected = paired
    ? pairedModel(requested)
    : requested === "studio" && (!picked || picked === "muse")
      ? pairedModel("studio")
      : requested === "muse" && picked === "studio"
        ? "muse"
        : picked || "muse";
  const approved = models.find((item) => item.revision === selected);
  const forSlot = (slot: number): Wearer => (slot === 0 ? "studio" : "muse");
  const wearer: Wearer = approved ? forSlot(approved.slot) : (data.wearer ?? signedIn);
  const mens = wearer === "studio" && selected !== "local";
  const allUploads = useMemo(() => {
    if (!shared) return data.mine;
    const cloudIds = new Set(closet.items.map((p) => p.id));
    return [...closet.items, ...data.mine.filter((p) => !cloudIds.has(p.id))];
  }, [data.mine, closet.items, shared]);
  const mine = useMemo(() => allUploads.filter((p) => available(p, wearer)), [allUploads, wearer]);
  const portrait = useRef<HTMLCanvasElement | null>(null),
    writes = useRef(Promise.resolve());
  const current = useMemo(
    () => styled(mine, data, wearer),
    [mine, ids, topStyle, closure, socksStyle, bagStyle, wearer],
  );
  const photo = approved
    ? "/api/models/" + approved.slot + "/" + approved.revision
    : selected === "local"
      ? data.photo
      : selected === "studio"
        ? "/images/studio.webp"
        : "";
  const mensPreview = mens ? photo || "/images/studio.webp" : undefined;
  const modelId = photo ? (selected === "local" ? data.modelId || "personal" : selected) : "muse";
  const label = approved
    ? ["Studio portrait", "Muse portrait"][approved.slot]
    : selected === "local"
      ? "My photo"
      : selected === "studio"
        ? "Studio"
        : "Model";
  const [modelReady, setReady] = useState(false);
  async function refreshModels() {
    if (session.local) return;
    const token = ++refreshId.current;
    try {
      const r = await fetch("/api/models", { cache: "no-store" });
      if (!r.ok) throw Error("Models unavailable. Reopen the model picker to retry.");
      const { items } = await r.json();
      if (!Array.isArray(items)) throw Error("Unable to read the shared models.");
      if (token === refreshId.current) {
        setModels(items);
        modelWarning("");
        setReady(true);
      }
    } catch (e) {
      if (token === refreshId.current)
        modelWarning("Couldn’t refresh shared models. Check your connection.");
      throw e;
    }
  }
  useEffect(() => {
    if (session.local) return;
    const refresh = () => {
      if (!document.hidden) refreshModels().catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 120000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (modal === "photo") refreshModels().catch(() => {});
  }, [modal]);
  useEffect(() => {
    if (modelError && modal === "photo") notify(modelError);
  }, [modelError, modal]);
  const outfitKey = tryOnKey(modelId, outfit(data));
  const lastTry = trials[wearer];
  const exact =
    lastTry?.key === outfitKey
      ? lastTry.image
      : looks.find((l) => l.ai && !!l.mens === mens && tryOnKey(l.modelId, l) === outfitKey)?.image ||
        "";
  const legacy = current.find((p) => p.pic && !p.fitted);
  const visibleTry = exact && !current.some((p, i) => p.id !== ids[i]) ? exact : "";
  const idx = useMemo(() => choices(mine, active, wearer), [mine, active, wearer]);
  const [original, editCopy] = useState<Piece>();
  const [addSlot, setAddSlot] = useState(1);
  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    return [...mine, ...collection(wearer)].filter(
      (p) =>
        (filter === -1 ||
          (filter === -3 && p.wardrobe === "both") ||
          (filter === -2 && p.pic) ||
          p.slot === filter) &&
        p.name.toLowerCase().includes(term),
    );
  }, [mine, filter, query, wearer]);
  const fallback = current.some((p, i) => p.id !== ids[i]);
  const lookModel = models.find((m) => m.revision === look?.modelId);
  const lookWearer = lookModel ? forSlot(lookModel.slot) : (look?.wearer ?? wearer);
  const lookPieces = useMemo(
    () =>
      look
        ? resolve(
            allUploads.filter((p) => available(p, lookWearer)),
            look.ids,
            lookWearer,
          )
        : [],
    [look, allUploads, lookWearer],
  );
  const missingLook = look && lookPieces.some((p, i) => p.id !== look.ids[i]);
  const pendingItems = !closet.ready || !!closet.error;

  const sharedRemoval = modal === "deletePiece" && sharedPiece(toRemove);
  const change = (diff: Partial<Library>) => {
    const next = { ...data, wearer, ...diff };
    setData(next);
    writes.current = writes.current
      .then(() => saveLibrary(session, next))
      .then(() => warn(""))
      .catch(() => warn("Couldn’t save changes. Check available storage and browser privacy settings."));
  };
  useEffect(() => {
    if (modelReady && !modelError && !modal && selected !== "muse" && !photo) {
      change({ selected: wearer, personal: false });
      remember({});
      notify("The selected model changed. Choose a model to switch back.");
    }
  }, [selected, photo, modelReady, modal, modelError]);
  useEffect(() => {
    const t = setTimeout(() => notify(""), 2600);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => setLimit(pageSize), [filter, query, page, wearer]);
  useEffect(() => {
    const out = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !modal) setZoom(false);
    };
    document.addEventListener("keydown", out);
    return () => document.removeEventListener("keydown", out);
  }, [modal]);
  useEffect(() => {
    if (session.local) return;
    async function check() {
      if (!document.hidden)
        try {
          const current = await getSession();
          if (current.profile !== session.profile) location.replace("/");
        } catch {
          location.replace("/");
        }
    }
    const t = setInterval(check, 300000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);
  const close = () => {
    if (!busy) {
      setModal(null);
      editCopy(undefined);
      fail("");
      rendered("");
    }
  };
  function go(n: number) {
    setPage(n);
    setZoom(false);
    close();
    window.scrollTo(0, 0);
  }
  function side(who: Wearer) {
    const entry = byPerson(who);
    const model = entry
      ? "/api/models/" + entry.slot + "/" + entry.revision
      : who === "studio"
        ? "/images/studio.webp"
        : "";
    const choice = outfit(who === wearer ? data : (data.otherOutfit ?? fresh));
    const items =
      who === wearer
        ? current
        : styled(
            allUploads.filter((p) => available(p, who)),
            choice,
            who,
          );
    const valid = items.every((p, i) => p.id === choice.ids[i]);
    const key = tryOnKey(pairedModel(who), choice);
    const last = trials[who];
    const exact =
      last?.key === key
        ? last.image
        : looks.find((l) => l.ai && !!l.mens === (who === "studio") && tryOnKey(l.modelId, l) === key)
            ?.image;
    return {
      who,
      items,
      model,
      result: valid ? (exact ?? "") : "",
      selection: JSON.stringify([key, items.map((p) => p.id)]),
    };
  }
  function together() {
    change({ wearer, otherOutfit: data.otherOutfit ?? outfit(fresh) });
    setZoom(false);
    pair(true);
    go(0);
  }
  function solo() {
    change({ selected, personal: false });
    pair(false);
  }
  function switchTo(who: Wearer, model?: string): Partial<Library> {
    // A model owns its current selection. Never carry an exclusive piece
    // across wardrobes, even when changing directly from a saved look.
    const nextModel = model ?? (who === wearer ? selected : pairedModel(who));
    const next = { wearer: who, selected: nextModel, personal: nextModel === "local" };
    if (who === wearer) return next;
    const previous = outfit(data.otherOutfit ?? fresh);
    const allowed = allUploads.filter((p) => available(p, who));
    const nextIds = resolve(allowed, previous.ids, who).map((p) => p.id);
    return { ...next, ...previous, ids: nextIds, otherOutfit: outfit(data) };
  }
  function selectWardrobe(who: Wearer) {
    if (who !== wearer) {
      change(switchTo(who));
      undoStack([]);
    }
    setQuery("");
    setFilter(-1);
  }
  async function saveWardrobe(piece: Piece) {
    working(true);
    fail("");
    try {
      const updated = await movePiece(piece, assignment);
      closet.setItems((old) => old.map((p) => (p.id === piece.id ? updated : p)));
      if (!available(updated, wearer) && ids.includes(piece.id)) {
        change({ ids: ids.map((id, i) => (id === piece.id ? starter[i] : id)) });
        undoStack([]);
      }
      setModal(null);
      editWardrobe(undefined);
      notify(
        assignment === "both"
          ? "Available for both models"
          : "Available for " + wardrobeNames[assignment],
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  function fitExisting(piece: Piece) {
    editCopy(piece);
    setAddSlot(piece.slot);
    setModal("add");
  }
  function wear(p: Piece, extra: Partial<Library> = {}) {
    if (p.pic && !p.fitted) {
      fitExisting(p);
      return;
    }
    setActive(p.slot);
    const who = p.wardrobe && p.wardrobe !== "both" ? p.wardrobe : wearer;
    const target = switchTo(who);
    const next = (target.ids ?? ids).map((id, i) => (i === p.slot ? p.id : id));
    if (p.slot === 1 && p.fitted && (page === 1 || modal === "add")) next[2] = "none2";
    apply(next, {
      ...target,
      ...(p.slot === 1 && p.topStyle !== undefined ? { topStyle: p.topStyle } : {}),
      ...(p.slot === 2 && p.closure !== undefined ? { closure: p.closure } : {}),
      ...(p.slot === 4 && p.socksStyle !== undefined ? { socksStyle: p.socksStyle } : {}),
      ...extra,
    });
    go(0);
  }
  function apply(next: string[], extra: Partial<Library> = {}) {
    if (
      next.some((id, i) => id !== ids[i]) ||
      (extra.topStyle !== undefined && extra.topStyle !== topStyle) ||
      (extra.closure !== undefined && extra.closure !== closure) ||
      (extra.socksStyle !== undefined && extra.socksStyle !== socksStyle) ||
      (extra.bagStyle !== undefined && extra.bagStyle !== bagStyle)
    )
      undoStack((old) => [...old.slice(-16), outfit(data)]);
    if (extra.wearer && extra.wearer !== wearer) undoStack([]);
    change({ ...extra, ids: next });
  }
  function cycle(slot: number, direction: number) {
    const items = choices(mine, slot, wearer),
      i = items.findIndex((x) => x.id === current[slot].id);
    wear(items[(i + direction + items.length) % items.length]);
  }
  function shuffle() {
    apply(
      groups.map((_, i) => {
        const list = choices(mine, i, wearer).filter((p) => p.id !== ids[i]);
        return list[Math.floor(Math.random() * list.length)].id;
      }),
    );
  }
  function undo() {
    if (!history.length) {
      apply(starter, { topStyle: 0, closure: 0, socksStyle: 0, bagStyle: 0 });
      return;
    }
    change(history.at(-1)!);
    undoStack(history.slice(0, -1));
  }
  function add(slot: number) {
    editCopy(undefined);
    setAddSlot(slot);
    setModal("add");
  }
  function choose(i: number) {
    setActive(i);
    setModal("choose");
  }
  async function submitPiece({ bagStyle: carry, ...p }: Piece) {
    // A carry preference belongs to the current outfit, never to the shared bag.
    const style = p.slot === 7 && carry !== undefined ? { bagStyle: carry } : {};
    if (!shared) {
      wear(p, { ...style, mine: [p, ...data.mine] });
      notify("Added to closet");
      return;
    }
    const piece = await uploadPiece(p, sharedPiece(original));
    closet.setItems((items) => [piece, ...items.filter((item) => item.id !== piece.id)]);
    wear(piece, {
      ...style,
      ...(original && { mine: data.mine.filter((item) => item.id !== piece.id) }),
    });
    notify(
      piece.wardrobe === "both"
        ? "Saved for both models"
        : "Saved for " + wardrobeNames[piece.wardrobe ?? "both"],
    );
  }
  async function removePiece(piece: Piece) {
    fail("");
    working(true);
    try {
      if (sharedPiece(piece)) {
        await deletePiece(piece.id);
        closet.setItems((items) => items.filter((p) => p.id !== piece.id));
      }
      change({
        mine: data.mine.filter((p) => p.id !== piece.id),
        ids: ids.map((id, i) => (id === piece.id ? starter[i] : id)),
      });
      undoStack([]);
      close();
      notify(sharedPiece(piece) ? "Removed from shared closet" : "Removed from this device");
    } catch (e) {
      fail("Couldn’t confirm removal. " + (e as Error).message);
    } finally {
      working(false);
    }
  }
  function prepareSave() {
    if (legacy) {
      fitExisting(legacy);
      return;
    }
    if (photo && !visibleTry && !mens) {
      setModal(providers.openai ? "render" : "ai");
      return;
    }
    rendered(visibleTry);
    setName("");
    setModal("save");
  }
  async function save() {
    working(true);
    try {
      const image = aiPhoto || (await paint(current, "", mensPreview)).toDataURL("image/jpeg", 0.9);
      const next = {
        image,
        id: crypto.randomUUID(),
        name: name.trim() || "Look " + String(looks.length + 1).padStart(2, "0"),
        date: Date.now(),
        ids: current.map((p) => p.id),
        ai: !!aiPhoto,
        mens,
        wearer,
        topStyle,
        closure,
        socksStyle,
        bagStyle,
        modelId,
      };
      await writes.current;
      const library = { ...data, looks: [next, ...looks] };
      await saveLibrary(session, library);
      setData(library);
      setModal(null);
      rendered("");
      notify("Saved to your lookbook");
    } catch {
      fail("Couldn’t save this look. Check your available storage.");
    } finally {
      working(false);
    }
  }
  async function render() {
    working(true);
    fail("");
    try {
      let person = photo;
      if (!person.startsWith("data:image/")) {
        const model = await load(person || "/images/4.webp");
        const c = canvas(model.width, model.height);
        c.getContext("2d")!.drawImage(model, 0, 0);
        person = c.toDataURL("image/jpeg", 0.94);
      }
      const items = await Promise.all(current.map((p) => (p.index === 4 ? null : reference(p))));
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Muse-Try-On": "confirm" },
        body: JSON.stringify({
          person,
          items,
          topStyle,
          closure,
          socksStyle,
          bagStyle,
          fittedSlots: current.filter((p) => p.fitted).map((p) => p.slot),
        }),
      });
      if (!res.ok) throw Error(apiError(res));
      const { image } = await res.json();
      await load(image);
      remember((prev) => ({ ...prev, [wearer]: { key: outfitKey, image } }));
      rendered(image);
      const via = fallbackNote(res);
      if (via) notify(via);
      setName("");
      setModal("save");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  const saveBtn = (
    <button className="primary save" onClick={prepareSave} disabled={fallback && pendingItems}>
      <Heart size={19} /> {photo && !visibleTry && !mens ? "Try on" : "Save look"}
    </button>
  );
  const shuffleBtn = (
    <button className="outline shuffle" onClick={shuffle} aria-label="Shuffle look">
      <Shuffle size={18} />
      <span>Shuffle</span>
    </button>
  );
  const actions = (
    <>
      {shuffleBtn}
      {saveBtn}
    </>
  );
  const topOptions = <TopPicker value={topStyle} onChange={(n) => apply(ids, { topStyle: n })} />;
  const jacketOptions = current[2].index !== 4 && (
    <ClosurePicker value={closure} onChange={(n) => apply(ids, { closure: n })} />
  );
  const sockOptions = current[4].index !== 4 && (
    <SockPicker value={socksStyle} onChange={(n) => apply(ids, { socksStyle: n })} />
  );
  const bagOptions = current[7].index !== 4 && (
    <BagPicker value={bagStyle} onChange={(n) => apply(ids, { bagStyle: n })} />
  );
  const options = [null, topOptions, jacketOptions, null, sockOptions, null, null, bagOptions][active];
  return (
    <>
      <header className="mast">
        <div className="wrap">
          <button className="brand" onClick={() => go(0)} aria-label="Muse home">
            muse<span>.</span>
          </button>
          <nav aria-label="Main">
            {nav.map((n, i) => (
              <button key={n} onClick={() => go(i)} aria-current={page === i ? "page" : undefined}>
                {icons[i]}
                {n}
              </button>
            ))}
            <button
              className="mobile"
              onClick={() => add(page === 0 ? active : filter >= 0 ? filter : 1)}
            >
              <Plus />
              Add piece
            </button>
          </nav>
          <div className="utilities">
            <button
              className="outline addDesktop"
              onClick={() => add(page === 0 ? active : filter >= 0 && page === 1 ? filter : 1)}
            >
              <Plus size={18} /> Add piece
            </button>
            <div className="mobile mobileTools">
              {page === 0 && (
                <>
                  <button
                    className="icon"
                    aria-label="Undo"
                    disabled={
                      !history.length &&
                      !topStyle &&
                      !closure &&
                      !socksStyle &&
                      !bagStyle &&
                      ids.join() === starter.join()
                    }
                    onClick={undo}
                  >
                    <Undo2 />
                  </button>
                  {actions}
                </>
              )}
            </div>
            <button
              aria-label="My profile and privacy"
              className="avatar"
              onClick={() => setModal("account")}
            >
              <img alt="" src={photo || "/images/4.webp"} />
            </button>
          </div>
        </div>
      </header>
      {warning && (
        <div className="warning" role="alert">
          {warning}
        </div>
      )}
      {page === 0 && !warning && shared && (closet.error || fallback) && (
        <div className="closetNotice" role="status">
          {closet.error
            ? "Shared closet out of sync. " + closet.error
            : closet.ready
              ? "A piece is unavailable. Showing a sample instead."
              : "Loading shared pieces…"}
          {closet.error && (
            <button disabled={closet.syncing} onClick={closet.refresh}>
              Retry
            </button>
          )}
        </div>
      )}
      {page === 0 && (
        <main className="room wrap">
          {legacy && (
            <button className="legacyNotice" onClick={() => fitExisting(legacy)}>
              Fit {legacy.name} on the model <ChevronRight size={14} />
            </button>
          )}
          {paired ? (
            <Together
              wearer={wearer}
              sides={[side("muse"), side("studio")]}
              select={(who) => {
                if (who !== wearer) selectWardrobe(who);
              }}
              close={solo}
              models={() => setModal("photo")}
              capture={(c) => {
                portrait.current = c;
              }}
              cycle={(direction) => cycle(active, direction)}
            />
          ) : (
            <Stage
              {...{
                items: current,
                together,
                active,
                onActive: setActive,
                change: cycle,
                photo: visibleTry || (mens ? "" : photo),
                mens: mensPreview,
                label: visibleTry ? (label === "Model" ? "Try-on" : label) : label,
                showTry: !mens && !!photo && !visibleTry,
                onProfile: () => setModal("photo"),
                zoom,
                toggle: () => setZoom(!zoom),
                capture: (c) => {
                  portrait.current = c;
                },
                notify,
                ai: shared && !(fallback && pendingItems),
                openRender: () => setModal("ai"),
                fit: () => setModal(providers.openai ? "render" : "ai"),
              }}
            />
          )}
          <div className="composition">
            <header className="sectionTitle">
              <h1>{paired ? wardrobeNames[wearer] + "’s look" : "Your look"}</h1>
              <button
                className="text"
                disabled={
                  !history.length &&
                  !topStyle &&
                  !closure &&
                  !socksStyle &&
                  !bagStyle &&
                  ids.join() === starter.join()
                }
                onClick={undo}
              >
                {history.length ? <Undo2 size={16} /> : <RotateCcw size={16} />}
                {history.length ? "Undo" : "Reset"}
              </button>
            </header>
            <div className="outfit">
              {current.map((p, i) => (
                <button className="pieceRow" onClick={() => choose(i)} key={i}>
                  <Thumb piece={p} />
                  <span className="pieceInfo">
                    <small>{groups[i]}</small>
                    <b>{p.name}</b>
                  </span>
                  <ChevronRight size={18} />
                </button>
              ))}
            </div>
            <div className="styles">
              {topOptions}
              {jacketOptions}
              {sockOptions}
              {bagOptions}
            </div>
            <div className="controls">{actions}</div>
          </div>
          <div className="mobile rack">
            <Categories active={active} select={setActive} />
            <div className="rackHeader">
              <button onClick={() => choose(active)}>
                {groups[active]} <ChevronDown size={16} />
              </button>
              <span>{current[active].name}</span>
            </div>
            <Picker items={idx} current={current[active]} choose={wear} add={() => add(active)} />
            {options}
          </div>
        </main>
      )}
      {page === 1 && (
        <main className="wrap collection">
          <header className="sectionTitle">
            <h1>Closet</h1>
            <label className="search">
              <Search />
              <input
                type="search"
                placeholder="Search pieces"
                aria-label="Search pieces"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </header>
          <div className="wardrobeTabs" role="group" aria-label="Wardrobe">
            {(["studio", "muse"] as const).map((who) => (
              <button key={who} aria-pressed={wearer === who} onClick={() => selectWardrobe(who)}>
                {wardrobeNames[who]}’s wardrobe
              </button>
            ))}
          </div>
          <div className="filters">
            {["All pieces", ...(shared ? ["Uploads", "Both models"] : []), ...groups].map((name, i) => {
              const n = !shared ? i - 1 : i === 0 ? -1 : i === 1 ? -2 : i === 2 ? -3 : i - 3;
              return (
                <button key={i} className={filter === n ? "current" : ""} onClick={() => setFilter(n)}>
                  {name}
                </button>
              );
            })}
          </div>
          {shared && (
            <>
              <div className="closetStatus">
                <span role="status" className={closet.error ? "error" : undefined}>
                  {closet.error ? <CloudOff size={17} /> : <Cloud size={17} />}
                  {closet.syncing
                    ? "Refreshing shared closet…"
                    : closet.error
                      ? "Out of sync. " + closet.error
                      : mine.length + (mine.length === 1 ? " uploaded piece" : " uploaded pieces")}
                </span>
                <button className="link" onClick={closet.refresh} disabled={closet.syncing}>
                  <RefreshCw size={15} />
                  Refresh
                </button>
              </div>
              {data.mine.length > 0 && (
                <button className="legacy" onClick={() => fitExisting(data.mine[0])}>
                  Fit & share a piece from this device <ChevronRight size={16} />
                </button>
              )}
            </>
          )}
          <div className="gallery">
            {results.slice(0, limit).map((p) => (
              <article key={p.id} className="product">
                <button onClick={() => wear(p)} aria-label={"Wear " + p.name}>
                  <Thumb piece={p} />
                  <small>
                    {groups[p.slot]}
                    {p.fitted && " · AI fitted"}
                    {shared && p.pic && !sharedPiece(p) && " · Local"}
                  </small>
                  <b>{p.name}</b>
                  {ids.includes(p.id) && (
                    <i className="worn">
                      <Check size={14} /> On
                    </i>
                  )}
                </button>
                {sharedPiece(p) && (
                  <button
                    className="assignment"
                    aria-label={"Change wardrobe for " + p.name}
                    onClick={() => {
                      editWardrobe(p);
                      assign(p.wardrobe ?? "both");
                      setModal("wardrobe");
                    }}
                  >
                    {wardrobeNames[p.wardrobe ?? "both"]}
                    <ChevronDown size={14} />
                  </button>
                )}
                {p.pic && !p.fitted && (
                  <button
                    className="icon photoEdit"
                    aria-label={"Fit " + p.name}
                    title="Fit on the Muse model"
                    onClick={() => {
                      editCopy(p);
                      setAddSlot(p.slot);
                      setModal("add");
                    }}
                  >
                    <SlidersHorizontal size={17} />
                  </button>
                )}
                {p.pic && (
                  <button
                    className="icon trash"
                    aria-label={"Delete " + p.name}
                    onClick={() => {
                      remove(p);
                      setModal("deletePiece");
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </article>
            ))}
          </div>
          {limit < results.length && (
            <div className="morePieces">
              <span role="status">
                {limit} of {results.length} pieces
              </span>
              <button className="outline" onClick={() => setLimit((n) => n + pageSize)}>
                Show more
              </button>
            </div>
          )}
          {!results.length && !pendingItems && (
            <div className="empty">
              <Hanger />
              <h2>{query ? "No matching pieces" : "Your own collection"}</h2>
              <p>
                {query
                  ? "Try another name or category."
                  : "Add one piece at a time from your camera roll."}
              </p>
              <button className="primary" onClick={() => add(filter < 0 ? 1 : filter)}>
                Add a piece
              </button>
            </div>
          )}
        </main>
      )}
      {page === 2 && (
        <main className="wrap collection">
          <header className="sectionTitle">
            <h1>Lookbook</h1>
            <span>{looks.length} on this device</span>
          </header>
          {!looks.length ? (
            <div className="empty">
              <Heart />
              <h2>Save your first look</h2>
              <p>Keep outfits on this device to wear again.</p>
              <button className="primary" onClick={() => go(0)}>
                Open fitting room
              </button>
            </div>
          ) : (
            <div className="gallery looks">
              {looks.map((l) => (
                <button
                  key={l.id}
                  onClick={() => {
                    view(l);
                    setModal("look");
                  }}
                >
                  <img src={l.image} alt="" />
                  <b>{l.name}</b>
                  <small>
                    {new Date(l.date).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                    {l.ai ? " · AI try-on" : l.mens ? " · Menswear" : ""}
                  </small>
                </button>
              ))}
            </div>
          )}
        </main>
      )}
      {modal === "choose" && (
        <Sheet onClose={close} title={groups[active]}>
          <Picker items={idx} current={current[active]} choose={wear} add={() => add(active)} />
          {options}
        </Sheet>
      )}
      {modal === "save" && (
        <Sheet onClose={close} title={aiPhoto ? "AI try-on" : "Save look"}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) save();
            }}
          >
            <img
              className="saveImage"
              alt="Current look"
              src={aiPhoto || portrait.current?.toDataURL("image/jpeg", 0.86)}
            />
            <label className="field">
              Look name
              <input
                placeholder={"Look " + String(looks.length + 1).padStart(2, "0")}
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {failed && <p className="error">{failed}</p>}
            <button className="primary block" disabled={busy}>
              <Heart size={17} />
              {busy ? "Saving…" : "Save to lookbook"}
            </button>
          </form>
        </Sheet>
      )}
      {modal === "wardrobe" && editing && (
        <Sheet title="Change wardrobe" onClose={close}>
          <div className="wardrobeItem">
            <Thumb piece={editing} />
            <b>{editing.name}</b>
          </div>
          <fieldset disabled={busy} className="preparation">
            <WardrobePicker value={assignment} onChange={assign} />
            {failed && (
              <p role="alert" className="error">
                {failed}
              </p>
            )}
            <button
              className="primary block"
              disabled={busy || assignment === editing.wardrobe}
              onClick={() => saveWardrobe(editing)}
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </fieldset>
        </Sheet>
      )}
      {modal === "add" && !shared && (
        <Sheet title="Sample wardrobe" onClose={close}>
          <p>
            This local demo includes two wardrobes. Photo uploads and AI fitting require a private
            server.
          </p>
          <button className="primary block" onClick={() => go(1)}>
            Explore the closet
          </button>
        </Sheet>
      )}
      {modal === "add" && shared && (
        <AddPiece
          defaultWardrobe={signedIn}
          original={original}
          initial={addSlot}
          close={close}
          connected={!!providers.openai}
          fallback={providers.fallback}
          connect={() => {
            setReturnTo("add");
            setModal("keys");
          }}
          submit={submitPiece}
        />
      )}
      {modal === "photo" && (
        <Models
          together={!paired ? together : undefined}
          chosen={selected}
          items={models}
          localPhoto={data.photo}
          choose={(id, slot) => {
            if (slot === undefined) pair(false);
            const who =
              slot !== undefined ? forSlot(slot) : id === "muse" || id === "studio" ? id : wearer;
            change(switchTo(who, id));
            if (who !== wearer) undoStack([]);
            go(0);
          }}
          close={close}
        />
      )}
      {modal === "passcode" && (
        <Passcode
          close={() => setModal("account")}
          done={() => {
            close();
            notify("Passcode updated");
          }}
        />
      )}
      {modal === "look" && look && (
        <Sheet title={look.name} onClose={close}>
          <img className="saveImage" alt={look.name} src={look.image} />
          {look.ids[7] !== "none7" && look.bagStyle !== undefined && (
            <p>Bag · {bagStyles[look.bagStyle]}</p>
          )}
          <div className="strip">
            {lookPieces.map((p, i) =>
              look.ids[i] === p.id ? <Thumb piece={p} key={i} /> : <X key={i} />,
            )}
          </div>
          {missingLook && (
            <p>
              {pendingItems
                ? closet.error || "Loading shared pieces…"
                : "An unavailable piece will be replaced with a sample."}
            </p>
          )}
          {missingLook && closet.error && (
            <button className="outline block" disabled={closet.syncing} onClick={closet.refresh}>
              Refresh closet
            </button>
          )}
          <button
            className="primary block"
            disabled={missingLook && pendingItems}
            onClick={() => {
              pair(false);
              apply(
                lookPieces.map((p) => p.id),
                {
                  ...switchTo(lookWearer),
                  topStyle: look.topStyle ?? 0,
                  closure: look.closure || 0,
                  socksStyle: look.socksStyle || 0,
                  bagStyle: look.bagStyle ?? 0,
                  selected:
                    look.modelId === "studio" || models.some((m) => m.revision === look.modelId)
                      ? look.modelId
                      : data.photo && look.modelId === (data.modelId || "personal")
                        ? "local"
                        : "muse",
                },
              );
              go(0);
            }}
          >
            Wear this look
          </button>
          <button className="danger" onClick={() => setModal("deleteLook")}>
            <Trash2 size={16} />
            Delete look
          </button>
        </Sheet>
      )}
      {modal === "account" && (
        <Sheet title="My profile" onClose={close}>
          <button
            className="accountRow"
            onClick={() => {
              go(0);
              setModal("photo");
            }}
          >
            <UsersRound />
            Choose a model
            <ChevronRight />
          </button>
          {data.photo && (
            <button className="accountRow" onClick={() => setModal("removePhoto")}>
              <Trash2 />
              Forget photo on this device
              <ChevronRight />
            </button>
          )}
          <button className="accountRow" onClick={() => go(1)}>
            {shared ? <Cloud /> : <Hanger />}
            {shared ? "Shared closet" : "My closet"}
            <ChevronRight />
          </button>
          <p>
            <LockKeyhole size={17} />{" "}
            {session.local
              ? "Sample mode. Outfits and looks stay in this browser. Clearing site data removes them."
              : "Both of you can choose models and manage clothing in either wardrobe. Your lookbook stays in this browser. Clearing browser data removes local looks."}
          </p>

          {!session.local && (
            <button
              className="accountRow"
              onClick={() => {
                setReturnTo("account");
                setModal("keys");
              }}
            >
              <KeyRound />
              AI connections
              <ChevronRight />
            </button>
          )}
          {shared && (
            <p>
              {providers.openai
                ? "AI try-on sends selected photos to OpenAI only when you confirm."
                : "Connect OpenAI for garment fitting and realistic try-ons."}
            </p>
          )}
          <p>
            On iPhone, open in Safari, tap Share and choose Add to Home Screen. Open it there before
            saving looks.
          </p>
          {!session.local && (
            <button className="accountRow" onClick={() => setModal("passcode")}>
              <LockKeyhole />
              Change passcode
              <ChevronRight />
            </button>
          )}
          {!session.local && (
            <form method="post" action="/logout">
              <button className="outline block">
                <LogOut size={17} />
                Sign out
              </button>
            </form>
          )}
          <button className="danger" onClick={() => setModal("clear")}>
            Clear my data on this device
          </button>
        </Sheet>
      )}
      {modal === "keys" && (
        <Keys providers={providers} update={update} close={() => setModal(returnTo)} />
      )}
      {modal === "ai" && (
        <Studio
          {...{
            providers,
            wearer,
            mine,
            keys: () => {
              setReturnTo("ai");
              setModal("keys");
            },
            close,
            render: () => setModal("render"),
            accept: (next) => {
              apply(next);
              go(0);
            },
          }}
        />
      )}
      {modal === "render" && (
        <Sheet title="AI try-on" onClose={close}>
          <p>
            <b>{photo ? "Try this look on " + label : "Try this look on Muse"}</b>
          </p>
          <div className="strip">
            {current.map((p) => (
              <Thumb piece={p} key={p.id} />
            ))}
          </div>
          <p>
            {photo ? "The selected model" : "The Muse model"} and selected garment references will go to
            OpenAI for processing. Only use photos you have permission to send. API charges apply.
          </p>
          {providers.fallback && (
            <p>
              Image fallback is on. If OpenAI rejects the first request, Muse may use{" "}
              {providers.fallback === "backup" ? "your backup key or " : ""}Image 2.5 Flare once.
            </p>
          )}
          <p>Top · {topStyle ? "Untucked" : "Tucked"}</p>
          {current[7].index !== 4 && <p>Bag · {bagStyles[bagStyle]}</p>}
          <p>Keep this window open. Fit and details may vary.</p>
          {failed && <p className="error">{failed}</p>}
          <button className="primary block" disabled={busy} onClick={render}>
            {busy ? "Creating your look…" : "Send photos & generate"}
          </button>
        </Sheet>
      )}
      {(modal === "removePhoto" ||
        modal === "deletePiece" ||
        modal === "deleteLook" ||
        modal === "clear") && (
        <Sheet
          title={
            modal === "clear"
              ? "Clear local data?"
              : modal === "removePhoto"
                ? "Remove local photo?"
                : modal === "deleteLook"
                  ? "Delete look?"
                  : sharedRemoval
                    ? "Delete for both of you?"
                    : "Delete local piece?"
          }
          onClose={close}
        >
          <p>
            {modal === "clear"
              ? "This permanently removes your model photo, local pieces and saved looks in this browser." +
                (shared ? " Your shared closet and models stay intact." : "")
              : modal === "deleteLook"
                ? "This removes “" + look?.name + "” from your lookbook."
                : modal === "deletePiece"
                  ? sharedRemoval
                    ? "This permanently deletes “" +
                      toRemove?.name +
                      "” and its fitted images from the shared closet for both of you. Saved looks keep their images."
                    : "This removes “" +
                      toRemove?.name +
                      "” from this device. Saved looks keep their images."
                  : "Saved looks keep their images. Delete those looks separately to remove all copies."}
          </p>
          {failed && (
            <p className="error" role="alert">
              {failed}
            </p>
          )}
          <button
            className="primary block"
            disabled={busy}
            onClick={() => {
              if (modal === "clear") {
                remember({});
                change(fresh);
                undoStack([]);
                go(0);
              }
              if (modal === "removePhoto") {
                remember({});
                change({
                  photo: "",
                  personal: false,
                  modelId: undefined,
                  selected: selected === "local" ? "muse" : selected,
                });
              }
              if (modal === "deleteLook") {
                remember({});
                change({ looks: looks.filter((x) => x.id !== look?.id) });
              }
              if (modal === "deletePiece" && toRemove) {
                removePiece(toRemove);
                return;
              }
              close();
            }}
          >
            {busy ? "Removing…" : sharedRemoval ? "Delete for both of us" : "Confirm removal"}
          </button>
          <button className="outline block" onClick={close} disabled={busy}>
            Cancel
          </button>
        </Sheet>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
async function start() {
  const session = await getSession();
  const initial = await readLibrary(session);
  root.render(<App session={session} initial={initial} />);
}
start().catch(() =>
  root.render(
    <div className="empty">
      <h2>Couldn’t open your closet</h2>
      <p>Check that this browser allows local storage and sign in again.</p>
      <button className="primary" onClick={() => location.reload()}>
        Reload
      </button>
    </div>,
  ),
);
