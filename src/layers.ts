import { canvas, load } from "./bitmap";
import type { Piece } from "./catalog";
// Coordinates in the 512 × 768 fitting room. Each cell is stored at double
// resolution. The same geometry drives extraction, swipes, previews and AI references.
const boxes = [
  [126, 0, 260, 122],
  [80, 104, 352, 316],
  [64, 80, 384, 384],
  [66, 256, 380, 462],
  [160, 512, 192, 256],
  [105, 530, 302, 238],
  [198, 26, 114, 72], // Eyes, bridge and temples, with room to align the face
  [246, 170, 266, 440], // Left forearm and the space beside the model's left hip
];
export function geometry(slot: number) {
  const [x, y, w, h] = boxes[slot];
  return { x, y, w, h, cols: slot === 1 || slot === 2 || slot === 4 ? 2 : 1, rows: slot === 2 ? 2 : 1 };
}
export const pathToThumb = (url: string) => url.replace(/\/(?:fitted|cutout)$/, "/thumb");
export async function template(slot: number) {
  const base = await load("/images/4.webp");
  const { x, y, w, h, cols, rows } = geometry(slot);
  if (slot === 1) {
    const c = canvas(1536, 1024);
    for (const dx of [0, 768]) c.getContext("2d")!.drawImage(base, 128, 0, 768, 1024, dx, 0, 768, 1024);
    return c.toDataURL("image/jpeg", 0.96);
  }
  const size = slot === 4 ? 4 : 2;
  const tiled = cols > 1;
  const c = tiled ? canvas(w * size * cols, h * size * rows) : canvas(1024, 1536);
  const ctx = c.getContext("2d")!;
  if (!tiled) ctx.drawImage(base, 0, 0);
  else
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        ctx.drawImage(base, x * 2, y * 2, w * 2, h * 2, i * w * size, j * h * size, w * size, h * size);
      }
  return c.toDataURL("image/jpeg", 0.96);
}
// Keep the photographed neckline, folds and natural edges while removing
// unchanged studio pixels. A soft difference matte allows other layers to show
// through. Key occlusion areas use the known neutral pose, including shoulders
// and the gap between sleeves around the skirt.
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// A few pixels of camera drift can turn a cheek or the side of an arm into
// a false accessory. Register against landmarks outside the requested edit.
function alignAccessory(shot: ImageData, base: ImageData, glasses: boolean) {
  const { width, height, data } = shot;
  const anchors: number[] = [];
  const stride = glasses ? 2 : 5;
  const reach = glasses ? 7 : 10;
  for (let y = reach; y < height - reach; y += stride) {
    for (let x = reach; x < width - reach; x += stride) {
      // Forehead and chin for glasses, tee, waistband and hem for handbags.
      if (glasses ? y > 32 && y < 112 : x > 114 && y > 92) continue;
      const k = (y * width + x) * 4 + 1;
      if (
        Math.abs(base.data[k - 8] - base.data[k + 8]) +
          Math.abs(base.data[k - width * 8] - base.data[k + width * 8]) >
        15
      )
        anchors.push(k);
    }
  }
  if (anchors.length < 30) return;
  let best = Infinity,
    dx = 0,
    dy = 0;
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const offset = (j * width + i) * 4;
      let distance = 0;
      for (const k of anchors) distance += Math.min(45, Math.abs(base.data[k] - data[k + offset]));
      const score = distance / anchors.length + 0.18 * (Math.abs(i) + Math.abs(j));
      if (score < best) {
        best = score;
        dx = i;
        dy = j;
      }
    }
  }
  if (!dx && !dy) return;
  const original = data.slice();
  data.set(base.data);
  const x = Math.max(0, -dx),
    length = (width - Math.abs(dx)) * 4;
  for (let row = Math.max(0, -dy); row < height - Math.max(0, dy); row++) {
    const source = ((row + dy) * width + x + dx) * 4;
    data.set(original.subarray(source, source + length), (row * width + x) * 4);
  }
}

// Keep thin rims, chains and handle edges, but remove disconnected noise
// such as a stray eyelash or a small change in the folds of the sample tee.
function cleanAccessory(shot: ImageData, glasses: boolean) {
  const { data, width, height } = shot;
  const count = width * height;
  const seen = new Uint8Array(count),
    queue = new Uint32Array(count);
  let left = 0,
    right = 0;
  for (let pixel = 0; pixel < count; pixel++) {
    if (seen[pixel] || !data[pixel * 4 + 3]) continue;
    let head = 0,
      tail = 1,
      solid = 0;
    seen[pixel] = 1;
    queue[0] = pixel;
    while (head < tail) {
      const p = queue[head++],
        x = p % width;
      if (data[p * 4 + 3] > 180) solid++;
      for (let row = p - width; row <= p + width; row += width) {
        if (row < 0 || row >= count) continue;
        for (let k = x ? row - 1 : row; k <= (x < width - 1 ? row + 1 : row); k++) {
          if (!seen[k] && data[k * 4 + 3]) {
            queue[tail++] = k;
            seen[k] = 1;
          }
        }
      }
    }
    const keep = solid >= (glasses ? 10 : 90);
    for (let i = 0; i < tail; i++) {
      const p = queue[i],
        k = p * 4;
      if (!keep) data.fill(0, k, k + 4);
      else if (data[k + 3] > 180) {
        if (p % width < (glasses ? 112 : 190)) left++;
        else right++;
      }
    }
  }
  if (glasses && Math.min(left, right) < 40)
    throw Error("The frames weren’t clear over both eyes. Try a front view of the glasses.");
  if (!glasses && (left + right < 1200 || right < 250))
    throw Error("The bag wasn’t clear beside the model’s hip. Try a photo showing the handles.");
}

// A continuous dark band across both eyes identifies sunglass lenses.
// Recover the opacity over dark pupils without filling clear wire frames.
function tintedLensBand(shot: ImageData) {
  const { x, y } = geometry(6);
  let first = 0;
  for (let row = 92; row <= 164; row++) {
    let dark = 0;
    const start = ((row - y * 2) * shot.width + 458 - x * 2) * 4;
    for (let i = start; i < start + 400; i += 4) if (shot.data[i + 1] < 96) dark++;
    if (dark >= 40 && row < 164) {
      if (!first) first = row;
    } else {
      if (first && first < 132 && row > 120 && row - first >= 12)
        return { top: first / 2, bottom: (row - 1) / 2 };
      first = 0;
    }
  }
}
// On a dark skirt, a dark jacket can match the reference even though it
// completely covers the waistband. Locate its lower seam across the whole
// front, then retain the opaque fabric above it, including its deepest folds.
function garmentHem(d: Uint8ClampedArray, w: number, h: number, offset: number) {
  let best = 0,
    hem = 266;
  const step = w * 4;
  for (let y = 267; y < Math.min(421, h / 2 + offset - 3); y++) {
    const row = 2 * (y - offset) * step;
    let score = 0,
      count = 0;
    for (let i = row + 4 * (w / 2 - 111); i < row + 4 * (w / 2 + 111); i += 8) {
      const before = d[i - step * 4],
        after = d[i + step * 4];
      if (after > 86 || Math.abs(after - d[i + step * 4 + 2]) > 18) continue;
      const diff = Math.abs(before - after) + Math.abs(d[i - step * 4 + 2] - d[i + step * 4 + 2]);
      if (diff >= 15) {
        count++;
        score += Math.min(140, diff);
      }
    }
    if (count > 32 && score > best) {
      best = score;
      hem = y;
    }
  }
  return hem;
}
function extract(ctx: CanvasRenderingContext2D, base: ImageData, slot: number, frame: number) {
  const { x, y, w, h, cols } = geometry(slot);
  const left = (frame % cols) * w * 2,
    top = Math.floor(frame / cols) * h * 2;
  const shot = ctx.getImageData(left, top, 2 * w, 2 * h),
    d = shot.data,
    b = base.data;
  const accessory = slot === 6 || slot === 7;
  if (accessory) alignAccessory(shot, base, slot === 6);
  const lenses = slot === 6 ? tintedLensBand(shot) : undefined;
  const hem = (slot === 2 || slot === 1) && frame > 0 ? garmentHem(d, shot.width, shot.height, y) : 0;
  let changed = 0;
  for (let k = 0; k < d.length; k += 4) {
    const X = x + ((k / 4) % (2 * w)) / 2,
      Y = y + Math.floor(k / 4 / (2 * w)) / 2,
      mid = Math.abs(X - 254);
    const delta = Math.max(
      Math.abs(d[k] - b[k]),
      Math.abs(d[k + 1] - b[k + 1]),
      Math.abs(d[k + 2] - b[k + 2]),
    );
    let alpha = clamp((delta - 14) / 26);
    if (slot === 0 && Y > 108) alpha = 0;
    if (slot === 1) {
      if (Y > 141 && Y < 263 && mid < 49) alpha = 1;
      // Where the neckline changes, leave the narrow exposed V intact.
      if (
        Y < 132 &&
        mid < 36 &&
        d[k] - d[k + 1] < 98 &&
        d[k + 1] - d[k + 2] > 12 &&
        b[k] - b[k + 1] > 15
      )
        alpha = 0;
      if (frame === 1 && Y >= 258 && mid < Math.min(85, 55 + Math.max(0, Y - 260) * 0.32)) {
        // Keep the full front of a dark shirt where it covers a dark skirt.
        // Let the matte follow the curved hem and clear the skirt below it.
        if (Y < hem - 5) alpha = 1;
        else if (Y > hem + 14 && d[k] < 72 && b[k] < 72 && delta < 38) alpha = 0;
      }
      if (frame === 0 && Y > 262 && mid < Math.min(79, 58 + (Y - 264) * 0.37)) {
        alpha *= clamp((270 - Y) / 2);
        if (b[k] < 65 && d[k] < 65 && delta < 32) alpha = 0;
      }
      if (
        Y > 191 &&
        mid > 53 &&
        d[k] > 108 &&
        d[k] - d[k + 1] > 19 &&
        d[k] - d[k + 1] < 92 &&
        d[k + 1] - d[k + 2] > 7 &&
        d[k + 1] > 68 &&
        b[k] - b[k + 1] > 14
      )
        alpha = 0;
      if (Y > 390) alpha *= clamp((412 - Y) / 22);
    }
    if (slot === 2) {
      if (Y < 107 || Y > 430) alpha = 0;
      // Protect the tee opening, regardless of which colour will be worn.
      if (
        Y > 119 &&
        Y < 269 &&
        mid < 46 &&
        d[k] > 180 &&
        Math.abs(d[k] - d[k + 2]) < 13 &&
        d[k + 1] > 175
      )
        alpha *= clamp((delta - 34) / 32);
      if (Y >= 268 && mid < Math.min(81, 48 + (Y - 268) * 0.38) && d[k] < 70 && b[k] < 70)
        alpha *= clamp((delta - 16) / 25);
      if (Y > 135 && Y < 257 && mid > 48 && mid < 73) alpha = 1;
      if (Y >= 256 && Y < hem && mid < Math.min(63, 53 + (Y - 256) * 0.24)) alpha = 1;
      if (Y >= 263 && Y < hem + 2 && mid < 74 && d[k] - d[k + 2] > 13) alpha = 1;
      if (Y >= 267 && mid < 70 && d[k] - d[k + 2] > 20 && d[k + 1] < 140 && b[k] < 63) alpha = 1;
    }
    if (slot === 3) {
      if (Y > 268 && Y < 421 && mid < 51 + (Y - 268) * 0.2) alpha = 1;
      if (Y < 264 || (Y < 375 && mid > 94) || Y > 699) alpha = 0;
    }
    if (slot === 4) {
      // Shoes are applied last. Keep the sock fabric up to each shoe opening.
      if (Y > 705 || Y < 523) alpha = 0;
      else if (Y > 699 && d[k] < 75 && b[k] < 75) alpha = 0;
    }
    if (slot === 5 && Y > 699 && Y < 755 && mid < 90) alpha = 1;
    if (slot === 5 && Y > 698 && mid < 28) alpha = 0;
    if (slot === 6) {
      // A narrow, feathered band avoids stamping an edited face over the
      // selected hat. Unchanged pixels inside clear lenses remain transparent.
      if (lenses) {
        if (mid < 29 && Y >= lenses.top && Y <= lenses.bottom)
          alpha = Math.max(alpha, clamp((126 - d[k + 1]) / 34));
        alpha *= clamp((Y - lenses.top + 2) / 1.5) * clamp((lenses.bottom + 2.5 - Y) / 1.5);
      }
      const reach = 37 - 7 * clamp((Y - 66) / 11);
      alpha *= clamp((reach - mid) / 3) * clamp((Y - 44) / 5) * clamp((81 - Y) / 5);
    }
    if (slot === 7) {
      // Leave the centre of the outfit alone. At the elbow only the handle
      // should be visible, while the body of a large bag can cross the hip.
      const inner = 258 + 46 * clamp((334 - Y) / 96);
      alpha *= clamp((X - inner) / 6) * clamp((Y - 190) / 9) * clamp((607 - Y) / 9);
      if (X < 362 && Y < 443) {
        const skin = d[k] - d[k + 1] > 14 && d[k + 1] - d[k + 2] > 7 && d[k + 1] > 87;
        if (skin && b[k] - b[k + 1] > 14 && delta < 64) alpha *= clamp((delta - 39) / 25);
      }
    }
    if (alpha > 0.25 && delta > 38) changed++;
    d[k + 3] = Math.round(255 * alpha);
    if (!accessory && !d[k + 3]) d[k] = d[k + 1] = d[k + 2] = 0;
  }
  if (changed < 80) throw Error("The garment wasn’t visible in the result. Try a clearer photo.");
  // Slight movement of a wrist or shoulder makes a thin outline in the
  // difference image. Remove sparse edges without eroding dense fabric.
  {
    const width = shot.width,
      height = shot.height,
      stride = width + 1;
    const sums = new Uint32Array(stride * (height + 1));
    for (let row = 0; row < height; row++) {
      let n = 0;
      for (let col = 0; col < width; col++) {
        const k = (row * width + col) * 4;
        if (d[k + 3] > 190) n++;
        sums[(row + 1) * stride + col + 1] = sums[row * stride + col + 1] + n;
      }
    }
    const radius = slot === 1 ? 15 : slot === 0 ? 11 : slot === 6 ? 3 : slot === 7 ? 5 : 7;
    const coverage = (col: number, row: number, r: number) => {
      const x0 = Math.max(0, col - r),
        x1 = Math.min(width, col + r + 1);
      const y0 = Math.max(0, row - r),
        y1 = Math.min(height, row + r + 1);
      return (
        (sums[y1 * stride + x1] -
          sums[y0 * stride + x1] -
          sums[y1 * stride + x0] +
          sums[y0 * stride + x0]) /
        ((x1 - x0) * (y1 - y0))
      );
    };
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++) {
        const k = (row * width + col) * 4;
        if (!accessory && !d[k + 3]) continue;
        const density = coverage(col, row, radius);
        // Dark sunglasses over pupils and dark bags over the skirt can have
        // nearly identical pixel values. Fill only small, dense interiors.
        if (
          accessory &&
          d[k + 3] < 255 &&
          d[k + 1] < 116 &&
          coverage(col, row, slot === 6 ? 11 : 15) > 0.72
        ) {
          d[k + 3] = 255;
        } else {
          d[k + 3] *= accessory ? clamp((density - 0.065) / 0.13) : clamp((density - 0.18) / 0.2);
        }
        if (!d[k + 3]) d[k] = d[k + 1] = d[k + 2] = 0;
      }
  }
  if (accessory) cleanAccessory(shot, slot === 6);
  ctx.putImageData(shot, left, top);
}
export async function makeLayer(slot: number, url: string) {
  const [img, model] = await Promise.all([load(url), load("/images/4.webp")]);
  const { x, y, w, h, cols, rows } = geometry(slot);
  const c = canvas(w * 2 * cols, h * 2 * rows),
    ctx = c.getContext("2d", { willReadFrequently: true })!;
  const aspect = cols === 1 ? 2 / 3 : slot === 2 ? 1 : 1.5;
  if (Math.abs(img.width / img.height - aspect) > 0.035)
    throw Error("Unexpected image framing. Check your photo and retry.");
  if (slot === 1) {
    // Each 768 × 1024 panel starts 128 pixels into the full portrait.
    for (let i = 0; i < 2; i++)
      ctx.drawImage(
        img,
        ((768 * i + x * 2 - 128) * img.width) / 1536,
        (y * 2 * img.height) / 1024,
        (w * 2 * img.width) / 1536,
        (h * 2 * img.height) / 1024,
        i * w * 2,
        0,
        w * 2,
        h * 2,
      );
  } else if (cols === 1) ctx.drawImage(img, -x * 2, -y * 2, 1024, 1536);
  else ctx.drawImage(img, 0, 0, c.width, c.height);
  const base = canvas(w * 2, h * 2),
    b = base.getContext("2d")!;
  b.drawImage(model, -x * 2, -y * 2);
  const neutral = b.getImageData(0, 0, w * 2, h * 2);
  for (let i = 0; i < cols * rows; i++) extract(ctx, neutral, slot, i);
  const data = c.toDataURL("image/webp", 0.96);
  if (!data.startsWith("data:image/") || data.length > 8000024)
    throw Error("This layer is too large to save.");
  return data;
}
// Tops saved before the two-style format contain one full-width frame.
export function sheetColumns(img: HTMLImageElement, slot: number) {
  return slot === 1 && img.width / img.height < 1.6 ? 1 : geometry(slot).cols;
}
export function drawLayer(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  slot: number,
  frame: number,
) {
  const { x, y, w, h, rows } = geometry(slot),
    cols = sheetColumns(img, slot),
    uw = img.width / cols,
    uh = img.height / rows;
  ctx.drawImage(img, (frame % cols) * uw, (Math.floor(frame / cols) % rows) * uh, uw, uh, x, y, w, h);
}
// Crop a single style for the closet tile or a later full-outfit reference.
// Empty parts of the atlas and the unselected button/sock styles are excluded.
async function detail(pic: string, slot: number, frame: number, limit: number) {
  const img = await load(pic);
  const cols = sheetColumns(img, slot),
    { rows } = geometry(slot);
  const w = img.width / cols,
    h = img.height / rows;
  const c = canvas(w, h),
    ctx = c.getContext("2d")!;
  ctx.drawImage(img, (frame % cols) * w, (Math.floor(frame / cols) % rows) * h, w, h, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let l = w,
    r = 0,
    t = h,
    b = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 180) continue;
    const x = (i / 4) % w,
      y = Math.floor(i / 4 / w);
    if (x < l) l = x;
    if (x > r) r = x;
    if (y < t) t = y;
    if (y > b) b = y;
  }
  if (r <= l || b <= t) throw Error("Empty fitting layer.");
  const ratio = Math.min(1, limit / Math.max(r - l + 1, b - t + 1));
  const out = canvas(Math.ceil((r - l + 1) * ratio), Math.ceil((b - t + 1) * ratio));
  const dest = out.getContext("2d")!;
  dest.imageSmoothingQuality = "high";
  dest.drawImage(c, l, t, r - l + 1, b - t + 1, 0, 0, out.width, out.height);
  return out;
}
export async function thumbnail(url: string, slot: number) {
  return (await detail(url, slot, 0, 240)).toDataURL("image/webp", 0.86);
}
export async function fittedDetail(p: Piece) {
  return detail(
    p.pic!,
    p.slot,
    p.slot === 1
      ? p.topStyle || 0
      : p.slot === 2
        ? p.closure || 0
        : p.slot === 4
          ? p.socksStyle || 0
          : 0,
    800,
  );
}
