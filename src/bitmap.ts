export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
const cache = new Map<string, Promise<HTMLImageElement>>();
export function load(url: string) {
  if (cache.has(url)) return cache.get(url)!;
  const result = new Promise<HTMLImageElement>((ok, err) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => {
      cache.delete(url);
      err(Error("This photo couldn’t be opened. Try a JPEG or PNG."));
    };
    i.src = url;
  });
  if (url.startsWith("/images/")) cache.set(url, result);
  if (url.startsWith("/api/closet/") && url.endsWith("/fitted")) {
    // Keep only a small working set in RAM, never the full wardrobe.
    const active = Array.from(cache.keys()).filter((key) => key.startsWith("/api/closet/"));
    if (active.length >= 9) cache.delete(active[0]);
    cache.set(url, result);
  }
  return result;
}
