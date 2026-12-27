import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";
import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Expand,
  Minimize2,
  ImagePlus,
  Plus,
  Upload,
  X,
  ScanFace,
  UsersRound,
} from "lucide-react";
import { groups, sheet, tileCell, singular, type Piece } from "./catalog";
import { paint, importFile } from "./studio";
import { pathToThumb } from "./layers";

export function Hanger() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9.6 6a2.4 2.4 0 1 1 3.5 2.15Q12 8.75 12 10v.8L2.8 16.3Q1 18.1 3.6 18.3h16.8q2.6-.2.8-2L12 10.8" />
    </svg>
  );
}
export function Thumb({ piece: p }: { piece: Piece }) {
  const cell = tileCell(p);
  if (p.index === 4)
    return (
      <div className="thumb none">
        <Ban size={21} />
      </div>
    );
  return (
    <div className="thumb">
      {p.pic ? (
        <img
          loading="lazy"
          decoding="async"
          src={p.pic.startsWith("/api/closet/") ? pathToThumb(p.pic) : p.pic}
          alt=""
        />
      ) : p.slot >= 6 ? (
        <img loading="lazy" alt="" src={sheet(p)} />
      ) : (
        <div
          aria-hidden
          style={{
            backgroundImage: "url(" + sheet(p) + ")",
            backgroundPosition:
              (cell.left * 100) / (1 - cell.width) + "% " + (cell.top * 100) / (1 - cell.height) + "%",
            backgroundSize: 100 / cell.width + "% " + 100 / cell.height + "%",
            ...(p.mens
              ? {
                  height: Math.min(84, (84 * cell.height) / cell.width) + "%",
                  width: Math.min(84, (84 * cell.width) / cell.height) + "%",
                }
              : {}),
          }}
        />
      )}
    </div>
  );
}
export function Sheet({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      d.close();
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Stage({
  items,
  mens,
  active,
  onActive,
  change,
  photo,
  showTry,
  label,
  onProfile,
  together,
  zoom,
  toggle,
  capture,
  notify,
  ai,
  openRender,
  fit,
  preview = false,
}: {
  items: Piece[];
  mens?: string;
  active: number;
  onActive: (n: number) => void;
  change: (i: number, d: number) => void;
  photo: string;
  showTry: boolean;
  label: string;
  onProfile: () => void;
  together?: () => void;
  zoom: boolean;
  toggle: () => void;
  capture: (img: HTMLCanvasElement) => void;
  notify: (t: string) => void;
  ai: boolean;
  openRender: () => void;
  fit: () => void;
  preview?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const inset = useRef<HTMLCanvasElement>(null);
  const [swap, flip] = useState(false);
  useEffect(() => {
    flip(false);
  }, [label, showTry]);
  useEffect(() => {
    if (!showTry) return;
    let current = true;
    paint(items)
      .then((c) => {
        if (current) inset.current?.getContext("2d")?.drawImage(c, 0, 0, 160, 240);
      })
      .catch(() => {
        if (current) notify("Couldn’t load outfit preview.");
      });
    return () => {
      current = false;
    };
  }, [items, showTry]);
  const start = useRef<{ x: number; y: number; slot: number } | null>(null);
  const [ready, setReady] = useState(false),
    [hover, setHover] = useState(-1);
  const [hint, setHint] = useState("");
  const timer = useRef(0);
  useEffect(() => {
    let keep = true;
    paint(items, swap && showTry ? "" : photo, mens)
      .then((c) => {
        if (!keep || !ref.current) return;
        ref.current.getContext("2d")!.drawImage(c, 0, 0);
        capture(c);
        setReady(true);
      })
      .catch((e) => {
        if (keep) {
          ref.current?.getContext("2d")?.clearRect(0, 0, 1024, 1536);
          setReady(false);
          notify(e.message || "Couldn’t load the preview.");
        }
      });
    return () => {
      keep = false;
    };
  }, [photo ? (swap ? items : null) : items, photo, swap, showTry, mens]);
  useEffect(() => () => clearTimeout(timer.current), []);
  function flash(text: string) {
    setHint(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHint(""), 1260);
  }
  function select(i: number, d: number) {
    onActive(i);
    if (d) change(i, d);
    flash(singular[i]);
  }
  const levels = [13.3, 27.7, 40, 55.4, 78.5, 91];
  const zoneSlot = (i: number) => (i === 0 && active === 6 ? 6 : i === 3 && active === 7 ? 7 : i);
  function down(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    const zone = levels.reduce((p, v, i) => (Math.abs(v - y) < Math.abs(levels[p] - y) ? i : p), 0);
    const slot = zoneSlot(zone);
    start.current = { x: e.clientX, y: e.clientY, slot };
    e.currentTarget.setPointerCapture(e.pointerId);
    setHover(slot);
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const { x, y, slot } = start.current;
    start.current = null;
    setHover(-1);
    const dx = e.clientX - x,
      dy = e.clientY - y;
    if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy)) select(slot, dx < 0 ? 1 : -1);
    else if (Math.abs(dx) + Math.abs(dy) < 12) select(slot, 0);
  }
  return (
    <section
      className={
        "stage" + (photo ? " personal" : "") + (zoom ? " zoom" : "") + (preview ? " preview" : "")
      }
      aria-label="Outfit preview"
    >
      <div
        className="gesture"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = null;
          setHover(-1);
        }}
      >
        <div className="frame">
          {!ready && !photo && (
            <img className="initial" src={mens ? "/images/studio.webp" : "/images/0.webp"} alt="" />
          )}
          <canvas
            ref={ref}
            aria-label={items.map((p) => p.name).join(", ")}
            role="img"
            width="1024"
            height="1536"
          />
        </div>
        {!preview &&
          levels.map((v, row) => {
            const i = zoneSlot(row);
            return (
              <div
                className={"zone" + (i === hover ? " hovering" : "") + (active === i ? " chosen" : "")}
                key={i}
                style={{ top: v + "%" }}
              >
                <button
                  title={"Previous " + groups[i].toLowerCase()}
                  aria-label={"Previous " + groups[i]}
                  onClick={() => select(i, -1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  title={"Next " + groups[i].toLowerCase()}
                  aria-label={"Next " + groups[i]}
                  onClick={() => select(i, 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            );
          })}
      </div>
      {!preview && (
        <>
          <button className="modelChoice" onClick={onProfile}>
            <ScanFace size={18} />
            {label}
            <ChevronDown size={15} />
          </button>
          {together && !zoom && (
            <button className="pairOpen" onClick={together} aria-label="Together">
              <UsersRound size={16} />
              <span>Together</span>
            </button>
          )}
          {ai && (
            <button className="stylist" onClick={openRender}>
              AI stylist
            </button>
          )}
          <button
            className="full"
            onClick={toggle}
            aria-label={zoom ? "Close expanded view" : "Expand view"}
          >
            {zoom ? <Minimize2 /> : <Expand />}
          </button>
          {showTry && (
            <div className="fitBtns">
              <button type="button" className="outfitToggle" onClick={() => flip(!swap)}>
                <canvas ref={inset} width="160" height="240" hidden={swap} />
                {swap && <img src={photo} alt="" />}
                {swap ? "View model" : "View outfit"}
              </button>
              <button onClick={fit}>
                <ScanFace size={15} /> Try on {label}
              </button>
            </div>
          )}
          {!!hint && (
            <div className="stageHint" role="status">
              {hint}
            </div>
          )}
        </>
      )}
    </section>
  );
}
export function Picker({
  items,
  current,
  choose,
  add,
}: {
  items: Piece[];
  current: Piece;
  choose: (p: Piece) => void;
  add: () => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const currentPage = Math.max(0, Math.floor(items.findIndex((p) => p.id === current.id) / 36));
  const [sheetNumber, setSheet] = useState(currentPage);
  useEffect(() => setSheet(currentPage), [currentPage, current.id]);
  const pages = Math.ceil(items.length / 36);
  const idx = Math.min(pages - 1, sheetNumber);
  useEffect(() => {
    const list = rail.current;
    const pick = list?.querySelector<HTMLElement>(".selected");
    if (list && pick && list.scrollWidth > list.clientWidth) {
      const left = pick.getBoundingClientRect().left - list.getBoundingClientRect().left;
      if (left < 0 || left + pick.offsetWidth > list.clientWidth)
        list.scrollLeft += left - (list.clientWidth - pick.offsetWidth) / 2;
    }
  }, [current.id]);
  return (
    <div className="picker" ref={rail}>
      {idx > 0 && (
        <button
          aria-label="Previous pieces"
          className="pick"
          onClick={() => {
            setSheet(idx - 1);
            if (rail.current) rail.current.scrollLeft = 0;
          }}
        >
          <div className="addTile">
            <ChevronLeft />
          </div>
          <span>Previous</span>
        </button>
      )}
      {items.slice(idx * 36, idx * 36 + 36).map((p) => (
        <button
          aria-label={p.name}
          title={p.name}
          className={"pick" + (current.id === p.id ? " selected" : "")}
          key={p.id}
          onClick={() => choose(p)}
        >
          <Thumb piece={p} />
          {current.id === p.id && (
            <i>
              <Check size={14} />
            </i>
          )}
          <span>{p.name}</span>
        </button>
      ))}
      {idx + 1 < pages && (
        <button
          aria-label="More pieces"
          className="pick"
          onClick={() => {
            setSheet(idx + 1);
            if (rail.current) rail.current.scrollLeft = 0;
          }}
        >
          <div className="addTile">
            <ChevronRight />
          </div>
          <span>More</span>
        </button>
      )}
      <button className="pick" onClick={add}>
        <div className="addTile">
          <Plus />
        </div>
        <span>Add piece</span>
      </button>
    </div>
  );
}
export function PhotoInput({
  update,
  replace = false,
}: {
  update: (s: string) => void;
  replace?: boolean;
}) {
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <>
      <label className={replace ? "outline fileSmall" : "file"}>
        <input
          type="file"
          accept="image/*"
          aria-label="Add clothing photo"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            setErr("");
            try {
              update(await importFile(f));
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        {replace ? <Upload size={18} /> : <ImagePlus />}
        <span>{busy ? "Preparing photo…" : replace ? "Replace photo" : "Choose a photo"}</span>
        {!replace && <small>One piece on a plain background</small>}
      </label>
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
    </>
  );
}
