import { useCallback, useEffect, useRef, useState } from "react";
import type { Piece, Wardrobe } from "./catalog";
import { load } from "./studio";
import { thumbnail, pathToThumb } from "./layers";

type Item = Pick<Piece, "id" | "slot" | "name"> & {
  created: number;
  fitted: boolean;
  wardrobe: Wardrobe;
};
const endpoint = "/api/closet";

function fromServer({ id, slot, name, fitted, wardrobe }: Item): Piece {
  const path = endpoint + "/" + encodeURIComponent(id);
  return fitted
    ? { id, slot, name, wardrobe, fitted, pic: path + "/fitted" }
    : { id, slot, name, wardrobe, pic: path + "/cutout", source: path + "/source" };
}

export function sharedPiece(piece?: Piece) {
  return !!piece?.pic?.startsWith(endpoint + "/");
}

async function request<T>(path: string, body?: object, controller = new AbortController()): Promise<T> {
  const timer = window.setTimeout(() => controller.abort(), body ? 60_000 : 20_000);
  try {
    const res = await fetch(endpoint + path, {
      cache: "no-store",
      signal: controller.signal,
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (res.status === 401 || res.status === 403) throw Error("Please sign in again.");
    if (res.status === 409) throw Error("This piece changed on another device. Refresh and try again.");
    if (res.status === 413) throw Error("Try a smaller clothing photo.");
    if (res.status === 429) throw Error("Wait a minute and try again.");
    if (res.status === 507) throw Error("Your shared closet is full. Remove a piece to make room.");
    if (res.status === 400 || res.status === 422) throw Error("Check the clothing photo and name.");
    if (!res.ok) throw Error("The shared closet is unavailable. Please try again.");
    return res.status === 204 ? (undefined as T) : await res.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw Error("Couldn’t read the response. Refresh and try again.");
    if (controller.signal.aborted || error instanceof TypeError)
      throw Error("Check your connection and try again.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadPiece(
  { id, slot, name, pic, fitted, closure, socksStyle, topStyle, wardrobe }: Piece,
  migrate = false,
) {
  if (!fitted || !pic?.startsWith("data:image/")) throw Error("Fit this piece on the model first.");
  const path = "/" + encodeURIComponent(id);
  const files = { fitted: pic, thumb: await thumbnail(pic, slot) };
  const { item } = await request<{ item: Item }>(
    migrate ? path + "/fit" : "",
    migrate ? files : { id, slot, name, wardrobe, ...files },
  );
  if (
    item?.id !== id ||
    !item.fitted ||
    item.slot !== slot ||
    item.name !== name.trim() ||
    (wardrobe && item.wardrobe !== wardrobe)
  )
    throw Error("Couldn’t verify the upload. Refresh your closet and try again.");
  const piece = fromServer(item);
  if (migrate) {
    await Promise.all([load(piece.pic!), load(pathToThumb(piece.pic!))]);
    await request<void>(path + "/purge", {});
  }
  return { ...piece, closure, socksStyle, topStyle };
}

export async function movePiece(piece: Piece, wardrobe: Wardrobe) {
  const { item } = await request<{ item: Item }>("/" + encodeURIComponent(piece.id) + "/wardrobe", {
    wardrobe,
    previous: piece.wardrobe ?? "both",
  });
  if (item?.id !== piece.id || item.wardrobe !== wardrobe)
    throw Error("Refresh to see this piece’s latest wardrobe.");
  return fromServer(item);
}
export async function deletePiece(id: string) {
  await request<void>("/" + encodeURIComponent(id) + "/delete", {});
}

// Only clothing URLs and names live in this in-memory index. The encrypted
// device library keeps the selected IDs, personal photo, looks and styling choices.
export function useCloset(local: boolean, paused: boolean) {
  const [items, setItems] = useState<Piece[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [ready, setReady] = useState(local);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (local || paused || pending.current || document.hidden) return;
    const controller = new AbortController();
    pending.current = controller;
    setSyncing(true);
    try {
      const { items } = await request<{ items: Item[] }>("", undefined, controller);
      if (pending.current !== controller) return;
      if (!Array.isArray(items)) throw Error("Couldn’t read the shared closet.");
      const next = items.map(fromServer);
      // Unchanged metadata must not trigger another full-size outfit repaint.
      setItems((previous) =>
        previous.length === next.length &&
        next.every(
          (p, i) =>
            p.id === previous[i].id &&
            p.slot === previous[i].slot &&
            p.name === previous[i].name &&
            p.fitted === previous[i].fitted &&
            p.wardrobe === previous[i].wardrobe,
        )
          ? previous
          : next,
      );
      setReady(true);
      setError("");
    } catch (e) {
      if (pending.current === controller) setError((e as Error).message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setSyncing(false);
      }
    }
  }, [local, paused]);
  useEffect(() => {
    if (local || paused) return;
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      // A response started before a mutation could resurrect a deleted piece.
      pending.current?.abort();
      pending.current = null;
      setSyncing(false);
    };
  }, [local, paused, refresh]);
  return { items, setItems, ready, syncing, error, refresh };
}
