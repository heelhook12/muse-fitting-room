import { canvas } from "./bitmap";
import type { Piece } from "./catalog";

type Ctx = CanvasRenderingContext2D;
type Bag = { x: number; y: number; w: number; h: number; grip: number; body: number; color: number[] };
const measurements = new WeakMap<HTMLImageElement, Bag>();

// Fitted photos carry the old forearm placement as transparent padding.
// Measure the visible bag once, including the handle, in its native pixels.
function measure(img: HTMLImageElement) {
  const cached = measurements.get(img);
  if (cached) return cached;
  const { width, height } = img;
  const c = canvas(width, height),
    ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, width, height).data;
  const rows = new Uint32Array(height);
  let x = width,
    y = height,
    r = 0,
    b = 0;
  for (let i = 0; i < width * height; i++) {
    if (d[i * 4 + 3] < 160) continue;
    const col = i % width,
      row = Math.floor(i / width);
    rows[row]++;
    x = Math.min(x, col);
    r = Math.max(r, col);
    y = Math.min(y, row);
    b = Math.max(b, row);
  }
  if (r <= x || b <= y) throw Error("The bag has no visible handle or body.");
  const w = r - x + 1,
    h = b - y + 1;
  // Locate the first wide band of leather and the midpoint of the grip.
  const body = Math.max(
    y,
    rows.findIndex((n) => n > w * 0.46),
  );
  let grip = 0,
    count = 0;
  const color = [0, 0, 0];
  for (let row = y; row <= y + h * 0.06; row++) {
    for (let col = x; col <= r; col++) {
      const k = (row * width + col) * 4;
      if (d[k + 3] < 185) continue;
      grip += col - x;
      count++;
      for (let ch = 0; ch < 3; ch++) color[ch] += d[k + ch];
    }
  }
  const result = {
    x,
    y,
    w,
    h,
    grip: count ? grip / count / w : 0.5,
    body: (body - y) / h,
    color: count ? color.map((v) => v / count) : [60, 42, 33],
  };
  measurements.set(img, result);
  return result;
}

// Carry anchors use the full-resolution 1024 × 1536 portraits. Keep the
// fingers in front of the handle where the hand curls around the grip.
const fingers = [
  "M670 772Q666 790 670 814L669 843Q675 857 684 845L688 818L690 807L693 826L686 845L663 856L662 870Q675 877 701 857L720 811L712 770Z",
  "M661 769L656 829Q662 845 672 831L678 792L684 805L681 833L660 852Q654 866 661 869L693 854L704 839L720 801L715 775Z",
];

function leather(ctx: Ctx, path: Path2D, color: number[], width: number) {
  ctx.lineCap = "round";
  for (const [size, light] of [
    [width + 2, 0.48],
    [width, 0.85],
    [width * 0.69, 1.1],
    [width * 0.32, 1.22],
  ]) {
    ctx.strokeStyle = "rgb(" + color.map((n) => Math.round(n * light)).join(",") + ")";
    ctx.lineWidth = size;
    ctx.stroke(path);
    ctx.shadowColor = "transparent";
  }
}

// Read the outer sleeve and shoulder from the dressed frame. A heavy
// jacket and a short-sleeved tee have different outlines. Hide the rear
// strap behind that outline until it reaches the outside of the arm.
function shoulderEdges(ctx: Ctx, mens: boolean, jacket: boolean) {
  const { data } = ctx.getImageData(575, 205, 300, 246);
  const garment = (x: number, y: number) => {
    const k = ((y - 205) * 300 + x - 575) * 4;
    const bg = ((y - 205) * 300 + 299) * 4;
    return (
      Math.abs(data[k] - data[bg]) +
        Math.abs(data[k + 1] - data[bg + 1]) +
        Math.abs(data[k + 2] - data[bg + 2]) >
      18
    );
  };
  const sx = mens ? 623 : 617;
  let sy = (mens ? 265 : 273) - (jacket ? 12 : 0);
  for (let y = 215; y < 292; y++) {
    if (garment(sx, y) && garment(sx, y + 3) && garment(sx, y + 6)) {
      sy = y;
      break;
    }
  }
  const exitY = mens ? 407 : 377;
  let edge = mens ? 700 : 678;
  for (let x = 803; x > 642; x--) {
    if (garment(x, exitY) && garment(x - 3, exitY)) {
      edge = x;
      break;
    }
  }
  return { sx, sy, edge, exitY };
}

// Same reusable asset for both positions. Shoulder carry adds a matching
// strap to a short top handle. A crescent's strap extends from its buckles.
export function drawHandbag(
  ctx: Ctx,
  img: HTMLImageElement,
  piece: Piece,
  mens: boolean,
  jacket: boolean,
) {
  const bag = measure(img);
  const shoulder = piece.bagStyle === 1;
  const scale = Math.min((mens ? 240 : 224) / bag.w, (mens ? 330 : 305) / bag.h);
  const w = bag.w * scale * (shoulder ? 0.78 : 1),
    h = bag.h * scale;
  const left = shoulder ? (mens ? 765 : 741) - w / 2 : (mens ? 681 : 690) - w * bag.grip;
  const grip = mens ? 803 : 817;
  const handle = bag.body < 0.13 ? Math.min(78, w * 0.34) : 0;
  const top = shoulder ? (mens ? 727 : 686) - h : grip + handle;
  const crescent = piece.index === 1;
  const clip = shoulder && !piece.fitted ? (crescent ? 0.324 : 0.36) : 0;
  ctx.save();
  ctx.imageSmoothingQuality = "high";
  ctx.shadowColor = "#331c113b";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  if (shoulder) {
    const { sx, sy, edge, exitY } = shoulderEdges(ctx, mens, jacket);
    const endY =
      top + h * (crescent ? 0.36 : piece.fitted ? Math.max(0.06, Math.min(0.62, bag.body)) : 0.399);
    const inset = crescent ? 0.146 : 0.162;
    const endX = left + inset * w,
      far = left + (1 - inset) * w;
    // The back half of the strap emerges beyond the sleeve.
    const back = new Path2D();
    back.moveTo(edge - 6, exitY - 8);
    back.quadraticCurveTo((edge + far) / 2 + 7, (exitY + endY) / 2 - 13, far, endY + 2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(edge, exitY - 12, 275, 440);
    ctx.clip();
    leather(ctx, back, bag.color, 7);
    ctx.restore();
    ctx.shadowColor = "#28180e4f";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = -3;
    const strap = new Path2D();
    strap.moveTo(sx + 3, sy + 3);
    strap.quadraticCurveTo(sx - 1, sy + 3, sx, sy + 15);
    strap.bezierCurveTo(sx + 4, sy + 85, endX - 19, endY - 91, endX, endY + 3);
    leather(ctx, strap, bag.color, 10);
  } else {
    ctx.clip(new Path2D("M0 0H1024V1536H0Z " + fingers[Number(mens)]), "evenodd");
    if (handle) {
      const loop = new Path2D();
      loop.moveTo(left + w * 0.17, top + 5);
      loop.bezierCurveTo(
        left + w * 0.17,
        grip - handle / 3,
        left + w * 0.83,
        grip - handle / 3,
        left + w * 0.83,
        top + 5,
      );
      leather(ctx, loop, bag.color, 10);
    }
  }
  ctx.shadowOffsetX = -3;
  ctx.shadowOffsetY = 5;
  ctx.shadowColor = "#32190e38";
  ctx.shadowBlur = 10;
  ctx.drawImage(
    img,
    bag.x,
    bag.y + bag.h * clip,
    bag.w,
    bag.h * (1 - clip),
    left,
    top + h * clip,
    w,
    h * (1 - clip),
  );
  ctx.restore();
}
