// All anchors are in the 1024 × 1536 studio frame. The input is the
// top 410 rows of an approved, front-facing portrait on a plain backdrop.
export const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function portraitFit(pixels: Uint8ClampedArray) {
  const invalid = () => Error("Couldn’t align this portrait. Select Studio to preview menswear.");
  const rows = [];
  for (let y = 0; y < 300; y++) {
    const start = y * 4096;
    let l = 700,
      r = 325,
      count = 0;
    // Relative contrast keeps warm studio backgrounds out of the face box.
    const green = (pixels[start + 4 * 300 + 1] + pixels[start + 4 * 725 + 1]) / 2;
    for (let x = 325; x < 700; x++) {
      const k = start + 4 * x;
      if (pixels[k + 1] < green - 40) {
        l = Math.min(l, x);
        r = x;
        count++;
      }
    }
    rows.push({ l, r, count });
  }
  const top = rows.findIndex((row) => row.count >= 18);
  const head = rows.slice(top + 40, top + 151).filter((row) => row.count > 50 && row.r - row.l < 250);
  if (top < 0 || top > 135 || head.length < 28) throw invalid();
  const median = (xs: number[], quantile = 0.5) =>
    xs.sort((a, b) => a - b)[Math.floor(xs.length * quantile)];
  const mid = Math.round(median(head.map((row) => (row.l + row.r) / 2)));
  const width = median(
    head.map((row) => row.r - row.l),
    0.7,
  );
  // The white crew neck begins below the last wide row of skin.
  let collar = 0;
  for (let y = top + 130; y < Math.min(405, top + 335); y++) {
    let skin = 0;
    for (let x = mid - 22; x <= mid + 22; x++) {
      const k = 4 * (y * 1024 + x);
      if (pixels[k] - pixels[k + 2] > 28 && pixels[k] - pixels[k + 1] > 7) skin++;
    }
    if (skin > 16) collar = y;
  }
  if (collar - top < 150 || width < 80) throw invalid();
  // A single scale keeps face proportions intact. Snap near-native sizes
  // to actual pixels so a second resize doesn't soften hair or eyewear.
  const fit = Math.min(1.6, 244 / (collar - top), 145 / width);
  const scale = Math.abs(fit - 1) < 0.025 ? 1 : fit;
  return { scale, dx: Math.round(505 - mid * scale), dy: Math.round(264 - collar * scale) };
}

// The visible shirt rises on both sides of the neck. Finish the transition
// before the tee starts, keeping the chin and centre of the beard opaque.
export function neckOpacity(x: number, y: number) {
  const side = clamp(Math.abs(x - 505) / 51);
  const end = 262 - 32 * side ** 2;
  return clamp((end - y) / (16 - 5 * side));
}
