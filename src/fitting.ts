import { apiError, fallbackNote } from "./ai";
import { resolve, type Piece } from "./catalog";
import { template, makeLayer, geometry } from "./layers";
import { paint } from "./studio";

export async function fitGarment(slot: number, garment: string) {
  const person = await template(slot);
  const res = await fetch("/api/render", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Muse-Try-On": "confirm" },
    body: JSON.stringify({
      mode: "fit",
      person,
      slot,
      garment,
      ...(slot === 1 ? { topPair: true } : {}),
    }),
  });
  if (!res.ok) throw Error(apiError(res));
  const result = await res.json();
  if (typeof result.image !== "string" || !result.image.startsWith("data:image/"))
    throw Error("Couldn’t read the fit. Try again.");
  const fitted = await makeLayer(slot, result.image);
  const { cols, rows } = geometry(slot);
  const preview: string[] = [];
  for (let i = 0; i < (slot === 7 ? 2 : cols * rows); i++) {
    const current: Piece[] = resolve(
      [],
      ["none0", "1-0", "none2", "3-0", "none4", "5-0", "none6", "none7"],
    );
    current[slot] = {
      id: "preview",
      slot,
      name: "Preview",
      pic: fitted,
      fitted: true,
      topStyle: slot === 1 ? i : 0,
      closure: slot === 2 ? i : 0,
      socksStyle: slot === 4 ? i : 0,
      bagStyle: slot === 7 ? i : 0,
    };
    const c = await paint(current);
    preview.push(c.toDataURL("image/jpeg", 0.9));
    c.width = 0;
  }
  return { fitted, preview, via: fallbackNote(res) };
}
