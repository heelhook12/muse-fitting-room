import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, UsersRound } from "lucide-react";
import { type Piece, type Wearer, wardrobeNames, groups } from "./catalog";
import { Thumb } from "./components";
import { paint } from "./studio";

export type Side = { who: Wearer; items: Piece[]; model: string; result: string; selection: string };

function Person({
  side,
  active,
  select,
  capture,
  cycle,
}: {
  side: Side;
  active: boolean;
  select: () => void;
  capture: (c: HTMLCanvasElement) => void;
  cycle: (direction: number) => void;
}) {
  const { items, model, result, selection, who } = side;
  const name = wardrobeNames[who];
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const [failed, error] = useState(false);
  const [view, setView] = useState<"model" | "outfit">("model");
  // The menswear wardrobe uses instant layers. The other side
  // can switch between an approved portrait and the Muse sample.
  const instant = who === "studio";
  const showModel = !!model && view === "model" && !result && !instant;
  const source = result || (showModel ? model : "");
  useEffect(() => {
    let current = true;
    error(false);
    paint(items, source, instant ? model : undefined)
      .then((c) => {
        if (!current || !canvas.current) return;
        canvas.current.getContext("2d")?.drawImage(c, 0, 0);
        if (active) capture(c);
      })
      .catch(() => {
        if (current) {
          error(true);
          canvas.current?.getContext("2d")?.clearRect(0, 0, 1024, 1536);
        }
      });
    return () => {
      current = false;
    };
  }, [source, source ? "" : selection, active, model]);
  return (
    <div
      className={
        "person" + (active ? " editing" : "") + (items[7].index !== 4 && !showModel ? " withBag" : "")
      }
    >
      <button
        className="personPick"
        aria-label={"Dress " + name}
        aria-pressed={active}
        onClick={select}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          start.current = undefined;
        }}
        onPointerUp={(e) => {
          const point = start.current;
          start.current = undefined;
          if (!point || !active) return;
          const dx = e.clientX - point.x;
          if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(e.clientY - point.y)) cycle(dx > 0 ? -1 : 1);
        }}
      >
        <span className="personName">
          {active && <Check size={15} />}
          {name}
        </span>
        <span className="pairedFrame">
          <canvas
            width={1024}
            height={1536}
            ref={canvas}
            role="img"
            aria-label={items.map((p) => p.name).join(", ")}
          />
        </span>
        <span className="pairPieces" aria-hidden="true">
          {items
            .filter((p) => p.index !== 4)
            .map((p) => (
              <Thumb key={p.id} piece={p} />
            ))}
        </span>
        <span className="pairKind">
          {failed
            ? "Couldn’t load"
            : result
              ? "AI try-on"
              : showModel
                ? "Personal model"
                : "Instant preview"}
        </span>
      </button>
      {model && !result && !instant && (
        <button
          className="viewPair"
          onClick={() => setView(showModel ? "outfit" : "model")}
          aria-label={"View " + name + "’s " + (showModel ? "outfit" : "model")}
        >
          {showModel ? "View outfit" : "View model"}
        </button>
      )}
    </div>
  );
}
export function Together({
  sides,
  wearer,
  select,
  close,
  capture,
  cycle,
  models,
}: {
  sides: Side[];
  wearer: Wearer;
  select: (who: Wearer) => void;
  close: () => void;
  capture: (c: HTMLCanvasElement) => void;
  cycle: (direction: number) => void;
  models: () => void;
}) {
  return (
    <section className="pairArea" aria-label="Together">
      <div className="pairNav">
        <button onClick={close}>
          <ChevronLeft size={15} />
          Solo
        </button>
        <b>Together</b>
        <button onClick={models}>
          <UsersRound size={15} /> Models
        </button>
      </div>
      <div className="paired">
        {sides.map((side) => (
          <Person
            key={side.who}
            side={side}
            active={wearer === side.who}
            capture={capture}
            select={() => select(side.who)}
            cycle={cycle}
          />
        ))}
      </div>
      <div className="pairHint">
        Dressing <strong>{wardrobeNames[wearer]}</strong> · Tap {wearer === "muse" ? "Studio" : "Muse"}{" "}
        to switch
      </div>
    </section>
  );
}
export function Categories({ active, select }: { active: number; select: (slot: number) => void }) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = rail.current,
      item = list?.querySelector<HTMLButtonElement>("[aria-pressed=true]");
    if (list && item) {
      if (
        item.offsetLeft < list.scrollLeft ||
        item.offsetLeft + item.offsetWidth > list.clientWidth + list.scrollLeft
      )
        list.scrollLeft =
          (item.previousElementSibling?.previousElementSibling as HTMLElement)?.offsetLeft ?? 0;
    }
  }, [active]);
  return (
    <div className="categoryRail" role="group" aria-label="Choose a category" ref={rail}>
      {[0, 6, 7, 1, 2, 3, 4, 5].map((i) => (
        <button key={i} onClick={() => select(i)} aria-pressed={active === i}>
          {groups[i]}
        </button>
      ))}
    </div>
  );
}
