import { useEffect, useRef, useState } from "react";
import { ChevronDown, KeyRound, LoaderCircle, LockKeyhole } from "lucide-react";
import { groups, singular, type Piece, type Wardrobe } from "./catalog";
import { PhotoInput, Sheet } from "./components";
import { BagPicker, ClosurePicker, SockPicker, TopPicker } from "./ClosurePicker";
import { WardrobePicker } from "./WardrobePicker";
import { fitGarment } from "./fitting";
import { cutout, lighting } from "./studio";
import "./add-piece.css";

type Props = {
  initial: number;
  defaultWardrobe: "studio" | "muse";
  original?: Piece;
  submit: (piece: Piece) => Promise<void>;
  close: () => void;
  connected: boolean;
  fallback: string;
  connect: () => void;
};

const examples = [
  "Everyday cap",
  "Cotton tee",
  "Weekend jacket",
  "Favourite jeans",
  "Crew socks",
  "Black loafers",
  "Favourite frames",
  "Leather handbag",
];

export function AddPiece(props: Props) {
  if (!props.connected)
    return (
      <Sheet title="Fit a piece" onClose={props.close}>
        <p>
          Connect OpenAI to see your piece on the Muse sample model. Review the fit before saving it to
          your closet.
        </p>
        <p className="muted">Each fit uses one billed image request. You choose when to send a photo.</p>
        <button type="button" className="primary block" onClick={props.connect}>
          <KeyRound size={18} /> Connect OpenAI
        </button>
      </Sheet>
    );
  return <PieceEditor key={props.original?.id} {...props} />;
}

type Fitting = Awaited<ReturnType<typeof fitGarment>> & { slot: number };

function PieceEditor({ original, fallback, initial, defaultWardrobe, submit, close }: Props) {
  const convertingShared =
    !!original?.source?.startsWith("/api/") || !!original?.pic?.startsWith("/api/closet/");
  const [wardrobe, setWardrobe] = useState<Wardrobe>(
    original?.wardrobe ?? (convertingShared ? "both" : defaultWardrobe),
  );
  const [id] = useState(() => original?.id ?? crypto.randomUUID());
  const [slot, setSlot] = useState(original?.slot ?? initial);
  const [name, setName] = useState(original?.name || "");
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(!!original);
  const [photo, setPhoto] = useState("");
  const [exposure, setExposure] = useState(0);
  const [light, setLight] = useState({ message: "", suggestion: 0 });
  const [fit, setFit] = useState<Fitting>();
  const [review, setReview] = useState(false);
  const [selected, setSelected] = useState(0);
  const [pending, setPending] = useState<"fit" | "save" | "">("");
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const busy = useRef(false);
  const body = useRef<HTMLFieldSetElement>(null);

  // Older pieces may have an original photo, just a cutout, or a private URL.
  useEffect(() => {
    if (!original) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function prepare() {
      for (const url of new Set([original?.source, original?.pic])) {
        if (!url || signal.aborted) continue;
        try {
          const image = url.startsWith("data:image/") ? url : await readPhoto(url, signal);
          if (!signal.aborted) setSource(image);
          return;
        } catch {
          // Try the cutout when the source is no longer available.
        }
      }
      if (!signal.aborted) setError("Couldn’t load this piece. Choose a new photo to fit it.");
    }
    prepare().finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [original?.source, original?.pic]);

  useEffect(() => {
    if (!source) return;
    let current = true;
    lighting(source)
      .then((assessment) => {
        if (current) setLight(assessment);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [source]);

  useEffect(() => {
    if (!source) return;
    let current = true;
    const timer = window.setTimeout(() => {
      cutout(source, 0, exposure)
        .then((image) => {
          if (current) setPhoto(image);
        })
        .catch(() => {
          if (current) setError("Couldn’t prepare this photo. Try another JPEG or PNG.");
        });
    }, 100);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [source, exposure]);

  function adjust(value: number) {
    if (value === exposure) return;
    setError("");
    setPhoto("");
    setExposure(value);
  }
  function showReview(next: boolean) {
    setError("");
    setReview(next);
    body.current?.closest("dialog")?.scrollTo(0, 0);
  }
  function dismiss() {
    if (busy.current) return;
    if (!fit || window.confirm("Discard this fit? Generating it again costs another image request."))
      close();
  }
  // Only the explicit fit button can start a charge, including on retries.
  async function generate() {
    if (!photo || busy.current) return;
    busy.current = true;
    setPending("fit");
    setError("");
    setAttempted(true);
    try {
      const result = await fitGarment(slot, photo);
      setFit({ ...result, slot });
      setSelected(0);
      showReview(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t generate a fit.");
    } finally {
      busy.current = false;
      setPending("");
    }
  }
  async function save() {
    if (!fit || busy.current) return;
    busy.current = true;
    setPending("save");
    setError("");
    try {
      await submit({
        id,
        slot: fit.slot,
        wardrobe,
        name: name.trim() || "My " + singular[fit.slot].toLowerCase(),
        pic: fit.fitted,
        fitted: true,
        ...(fit.slot === 1 && { topStyle: selected }),
        ...(fit.slot === 2 && { closure: selected }),
        ...(fit.slot === 4 && { socksStyle: selected }),
        ...(fit.slot === 7 && { bagStyle: selected }),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save your piece.");
    } finally {
      busy.current = false;
      setPending("");
    }
  }
  const wardrobeField = !convertingShared && <WardrobePicker value={wardrobe} onChange={setWardrobe} />;
  const nameField = (
    <label className="field">
      Name
      <input
        disabled={convertingShared}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={45}
        placeholder={examples[review && fit ? fit.slot : slot]}
        autoComplete="off"
      />
    </label>
  );
  return (
    <Sheet
      title={review ? "Review the fit" : original ? "Fit this piece" : "Add a piece"}
      onClose={dismiss}
    >
      <fieldset className="preparation addPiece" ref={body} disabled={!!pending} aria-busy={!!pending}>
        {review && fit ? (
          <>
            <img
              className="saveImage fitPreview"
              src={fit.preview[selected]}
              alt={`Muse sample model wearing ${name.trim() || singular[fit.slot].toLowerCase()}`}
            />
            {fit.slot === 1 && fit.preview.length === 2 && (
              <TopPicker value={selected} onChange={setSelected} />
            )}
            {fit.preview.length === 4 && <ClosurePicker value={selected} onChange={setSelected} />}
            {fit.slot === 4 && fit.preview.length === 2 && (
              <SockPicker value={selected} onChange={setSelected} />
            )}
            {fit.slot === 7 && fit.preview.length === 2 && (
              <BagPicker value={selected} onChange={setSelected} />
            )}
            {nameField}
            {fit.via && <p role="status">{fit.via}</p>}
            {wardrobeField}
            <p className="fitNote">
              {original
                ? "Saving replaces the old photo and cutout with the fitted piece and thumbnail."
                : "Only the fitted piece and thumbnail go into the shared closet."}{" "}
              Saving uses no additional image requests.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="button" className="primary block" onClick={save}>
              {pending ? "Saving…" : error ? "Retry save" : "Save & wear"}
            </button>
            <button type="button" className="link fitBack" onClick={() => showReview(false)}>
              Edit photo or category
            </button>
          </>
        ) : (
          <>
            {loading ? (
              <p role="status">Loading your piece…</p>
            ) : (
              <div
                className={source ? "cutout" : ""}
                onChangeCapture={(e) => {
                  const input = e.target as HTMLInputElement;
                  if (input.files?.length) {
                    // Never fit a stale image while a replacement is being decoded.
                    setSource("");
                    setPhoto("");
                    setExposure(0);
                    setLight({ message: "", suggestion: 0 });
                    setError("");
                  }
                }}
              >
                {source && <img src={photo || source} alt="Clothing photo for this fit" />}
                <PhotoInput key="picker" replace={!!source} update={setSource} />
              </div>
            )}
            {source && (
              <>
                {light.message && (
                  <div className="lightNote" role="status">
                    {light.message}
                    <button type="button" onClick={() => adjust(light.suggestion)}>
                      {light.suggestion > 0 ? "Try brighter" : "Try darker"}
                    </button>
                  </div>
                )}
                <label className="slide">
                  Exposure {exposure > 0 ? "+" : ""}
                  {exposure.toFixed(1)}
                  <input
                    type="range"
                    value={exposure}
                    min={-2}
                    max={2}
                    step={0.1}
                    onChange={(e) => adjust(+e.target.value)}
                  />
                </label>
              </>
            )}
            <div className="pieceFields">
              <label className="field">
                Category
                <span className="select">
                  <select
                    disabled={convertingShared}
                    value={slot}
                    onChange={(e) => setSlot(+e.target.value)}
                  >
                    {groups.map((group, i) => (
                      <option key={group} value={i}>
                        {group}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} />
                </span>
              </label>
              {nameField}
            </div>
            {wardrobeField}
            <p className="fitNote" id="fit-disclosure">
              <LockKeyhole size={15} /> Fitting sends this garment photo and the Muse sample model to
              OpenAI. Each new fit can incur API charges.{" "}
              {fallback && "Image fallback is on for one retry after a clear rejection."} The shared
              closet saves only a fitted layer and thumbnail.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="primary block"
              aria-describedby="fit-disclosure"
              disabled={!photo || !!pending}
              onClick={generate}
            >
              {pending ? (
                <>
                  <LoaderCircle className="fitSpin" size={17} /> Fitting on Muse…
                </>
              ) : attempted ? (
                "Fit again with AI"
              ) : (
                "Fit with AI"
              )}
            </button>
            {pending && (
              <p className="fitNote" role="status">
                Keep this screen open while Muse fits the piece.
              </p>
            )}
            {fit && (
              <button type="button" className="link fitBack" onClick={() => showReview(true)}>
                Return to previous fit
              </button>
            )}
          </>
        )}
      </fieldset>
    </Sheet>
  );
}

async function readPhoto(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, cache: "no-store", mode: "same-origin" });
  if (!response.ok) throw Error();
  const photo = await response.blob();
  if (!photo.type.startsWith("image/")) throw Error();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
}
