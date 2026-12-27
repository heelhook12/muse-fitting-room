import { clamp, neckOpacity, portraitFit } from "./portraitFit";
import { canvas, load } from "./bitmap";

// Only a previously approved, front-facing studio portrait is used here.
// The temporary canvas stays on the device for the current model revision.
// The image and its measurements never go to a third-party service.
let cached: { url: string; layer: Promise<HTMLCanvasElement> } | undefined;
export function studioPortrait(url: string) {
  if (cached?.url === url) return cached.layer;
  const layer = load(url)
    .then(align)
    .catch((e) => {
      if (cached?.url === url) cached = undefined;
      throw e;
    });
  cached = { url, layer };
  return layer;
}

function align(img: HTMLImageElement) {
  const scan = canvas(1024, 410);
  const s = scan.getContext("2d")!;
  s.drawImage(img, 0, 0, 1024, 1536);
  const { scale, dx, dy } = portraitFit(s.getImageData(0, 0, 1024, 410).data);
  const out = canvas(1024, 262);
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(scan, dx, dy, 1024 * scale, 410 * scale);

  // Replace the stock head completely. Match the photographed background to
  // the Studio backdrop while preserving strands of hair and the edges of ears.
  const area = ctx.getImageData(350, 0, 310, out.height),
    a = area.data;
  const matte = [245, 236, 235];
  for (let y = 0; y < out.height; y++) {
    const offset = y * 310 * 4;
    const left = a[offset + 13],
      right = a[offset + 306 * 4 + 1];
    for (let x = 0; x < 310; x++) {
      const k = offset + x * 4;
      const dx = Math.abs(x - 155);
      const t = x / 310;
      const bgGreen = left * (1 - t) + right * t;
      const contrast = bgGreen - a[k + 1];
      const alpha = a[k + 3] ? clamp((contrast - 8) / 36) : 0;
      // Above the shirt the only non-background pixels are hair and skin.
      // A warm neutral matte hides any part of the original actor's head.
      const inner = neckOpacity(x + 350, y);
      a[k + 3] = 255 * inner * clamp((140 - dx) / 41);
      for (let channel = 0; channel < 3; channel++) {
        a[k + channel] = Math.round(a[k + channel] * alpha + matte[channel] * (1 - alpha));
      }
    }
  }
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.putImageData(area, 350, 0);
  return out;
}
