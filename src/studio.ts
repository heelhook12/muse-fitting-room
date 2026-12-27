import { drawHandbag } from "./handbags";
import { dressMens } from "./mens";
import { sheet, tileCell, type Piece } from "./catalog";
import { canvas, load } from "./bitmap";
import { drawLayer, fittedDetail, sheetColumns } from "./layers";
export { canvas, load };
export async function importFile(file: File) {
  if (file.size > 30 * 1024 * 1024) throw Error("Choose an image under 30 MB.");
  const u = URL.createObjectURL(file);
  try {
    const img = await load(u);
    const r = Math.min(1, 1100 / Math.max(img.naturalHeight, img.naturalWidth));
    const c = canvas(Math.round(img.naturalWidth * r), Math.round(img.naturalHeight * r));
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/webp", 0.91);
  } finally {
    URL.revokeObjectURL(u);
  }
}
// Remove the plain backdrop connected to the edges, keeping enclosed details.
export function isolate(c: HTMLCanvasElement, threshold: number) {
  const w = c.width,
    h = c.height,
    ctx = c.getContext("2d")!,
    im = ctx.getImageData(0, 0, w, h),
    d = im.data;
  if (threshold > 0) {
    const seen = new Uint8Array(w * h),
      q = new Uint32Array(w * h);
    const corners = [0, w - 1, w * (h - 1), w * h - 1].map((i) => d.slice(i * 4, i * 4 + 3));
    let a = 0,
      b = 0;
    const visit = (i: number) => {
      if (seen[i]) return;
      seen[i] = 1;
      const p = i * 4;
      if (
        d[p + 3] < 15 ||
        corners.some(
          (col) =>
            (d[p] - col[0]) ** 2 + (d[p + 1] - col[1]) ** 2 + (d[p + 2] - col[2]) ** 2 <= threshold ** 2,
        )
      ) {
        d[p + 3] = 0;
        q[b++] = i;
      }
    };
    for (let i = 0; i < w; i++) {
      visit(i);
      visit(w * (h - 1) + i);
    }
    for (let i = 0; i < h; i++) {
      visit(w * i);
      visit(w * i + w - 1);
    }
    while (a < b) {
      const i = q[a++];
      if (i % w) visit(i - 1);
      if (i % w < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
    ctx.putImageData(im, 0, 0);
  }
  let x1 = w,
    y1 = h,
    x2 = 0,
    y2 = 0;
  for (let i = 0; i < w * h; i++)
    if (d[i * 4 + 3] > 75) {
      const x = i % w,
        y = Math.floor(i / w);
      x1 = Math.min(x, x1);
      x2 = Math.max(x, x2);
      y1 = Math.min(y, y1);
      y2 = Math.max(y, y2);
    }
  if (x2 <= x1 || y2 <= y1) throw Error("Lower the background removal and try again.");
  const out = canvas(x2 - x1 + 1, y2 - y1 + 1);
  out.getContext("2d")!.drawImage(c, -x1, -y1);
  return out;
}
// Exposure estimates use the whole scene. A genuinely dark garment should
// never be brightened without someone comparing the colors first.
export async function lighting(source: string) {
  const img = await load(source),
    tiny = canvas(100, 100);
  const ctx = tiny.getContext("2d")!;
  ctx.drawImage(img, 0, 0, 100, 100);
  const data = ctx.getImageData(0, 0, 100, 100).data;
  const levels: number[] = [];
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 128)
      levels.push(Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722));
  if (!levels.length) return { message: "", suggestion: 0 };
  levels.sort((a, b) => a - b);
  const value = (f: number) => levels[Math.floor(f * levels.length)];
  if (value(0.9) < 110 || (value(0.9) < 145 && value(0.5) < 60))
    return {
      message:
        "This photo looks dark. Check the fabric color against the original. If details are missing, try indirect daylight.",
      suggestion: Math.min(
        1.5,
        Math.max(0.4, Math.round(Math.log2(145 / Math.max(1, value(0.9))) * 10) / 10),
      ),
    };
  if (value(0.1) > 216 && value(0.6) > 242)
    return {
      message:
        "The highlights look very bright. Lower exposure or retake the photo if you can’t see the texture.",
      suggestion: -0.5,
    };
  return { message: "", suggestion: 0 };
}
export async function cutout(source: string, tolerance: number, exposure = 0) {
  const img = await load(source),
    c = canvas(img.width, img.height);
  c.getContext("2d")!.drawImage(img, 0, 0);
  const result = isolate(c, tolerance);
  if (exposure !== 0) {
    const ctx = result.getContext("2d")!,
      frame = ctx.getImageData(0, 0, result.width, result.height);
    const d = frame.data;
    // Convert to linear light, scale the three channels equally, then return to sRGB.
    const lookup = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
      const v = i / 255,
        l = (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * 2 ** exposure;
      return 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);
    });
    for (let n = 0; n < d.length; n += 4)
      for (let channel = 0; channel < 3; channel++) d[n + channel] = lookup[d[n + channel]];
    ctx.putImageData(frame, 0, 0);
  }
  return result.toDataURL("image/webp", 0.92);
}
export async function tile(p: Piece, cut = false) {
  if (p.pic) return await load((!cut && p.source) || p.pic);
  if (p.slot >= 6) return load(sheet(p));
  const img = await load(sheet(p)),
    { left, top, width, height } = tileCell(p);
  const w = Math.round(width * img.width),
    h = Math.round(height * img.height),
    c = canvas(w, h);
  c.getContext("2d")!.drawImage(img, left * img.width, top * img.height, w, h, 0, 0, w, h);
  return cut ? isolate(c, 14) : c;
}
type Ctx = CanvasRenderingContext2D;
const arms =
  "M204 264Q177 335 169 384L170 430L91 430L91 105L424 105L424 430L338 430L337 384Q329 321 304 264Z";
const teeShape =
  "M229 124Q256 146 283 124Q298 134 321 138Q334 141 340 192L312 200L310 192L303 266Q252 273 205 265L198 193L197 201L166 193Q171 147 184 142Q212 132 229 124Z";
const looseFront =
  "M199 201L203 230Q203 259 193 285Q182 319 172 361Q254 379 334 361Q326 316 313 282Q302 242 311 201Z";
const looseTee =
  "M229 124Q256 146 283 124Q298 134 321 138Q334 141 340 192L312 200L311 194Q302 242 313 282Q326 316 334 361Q254 379 172 361Q182 319 193 285Q203 259 203 230L199 194L197 201L166 193Q171 147 184 142Q212 132 229 124Z";
// For older, single-frame pieces, take the fabric below the chest and
// follow the loose tee's contour. Keep logos, collar and sleeves as fitted.
const extensions = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
function freeHem(img: HTMLImageElement, loose: HTMLImageElement) {
  const cached = extensions.get(img);
  if (cached) return cached;
  const c = canvas(1024, 1536),
    ctx = c.getContext("2d")!;
  ctx.scale(2, 2);
  drawLayer(ctx, img, 1, 0);
  const src = ctx.getImageData(320, 400, 380, 125).data;
  ctx.save();
  ctx.clip(new Path2D(looseFront));
  ctx.drawImage(loose, 0, 0, 512, 768);
  ctx.restore();
  const patch = ctx.getImageData(320, 400, 380, 345),
    d = patch.data;
  for (let row = 0; row < 345; row++) {
    const k = row / 344;
    const sy = Math.round(112 * (1 - Math.pow(1 - k, 2.6)));
    const half = 100 + Math.max(0, k - 0.31) * 96;
    let l = 180,
      r = 200;
    while (l > 83 && src[(sy * 380 + l - 1) * 4 + 3] > 195) l--;
    while (r < 291 && src[(sy * 380 + r + 1) * 4 + 3] > 195) r++;
    if (r - l < 65) continue;
    for (let x = 0; x < 380; x++) {
      const p = (row * 380 + x) * 4;
      if (!d[p + 3] || Math.abs(x - 188) > half + 7) continue;
      const t = Math.max(0, Math.min(1, 0.5 + (x - 188) / (2 * half)));
      const source = (sy * 380 + Math.round(l + 4 + t * (r - l - 8))) * 4;
      const shade = Math.max(0.65, (d[p] + d[p + 1] + d[p + 2]) / 685);
      const blend = Math.min(1, row / 58);
      const from = (Math.min(row, 57) * 380 + x) * 4;
      for (let a = 0; a < 3; a++)
        d[p + a] = (1 - blend) * src[from + a] + blend * src[source + a] * shade;
    }
  }
  ctx.putImageData(patch, 320, 400);
  extensions.set(img, c);
  return c;
}
function tint(ctx: Ctx, shape: string, color: string, striped = false) {
  ctx.save();
  ctx.clip(new Path2D(shape));
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = color;
  if (striped) {
    for (let i = 126; i < 380; i += 7) {
      ctx.beginPath();
      ctx.moveTo(160, i);
      ctx.quadraticCurveTo(256, i + 4, 350, i);
      ctx.lineTo(350, i + 3);
      ctx.quadraticCurveTo(256, i + 7, 160, i + 3);
      ctx.fill();
    }
  } else ctx.fillRect(0, 0, 512, 768);
  ctx.restore();
}
// Shapes are in the 384 × 384 cells of the four stock jacket sheets.
// The front opening exposes the actual layer beneath it.
const openings = [
  [
    "M170 48C183 95 167 137 160 185L145 246H244L229 185C221 123 215 98 215 48Z",
    "M169 48C181 90 139 95 194 190C253 104 206 93 216 48Z",
    "M170 48Q184 91 194 139Q205 83 216 48Z",
    "M177 47L194 65L209 47Z",
  ],
  [
    "M168 48C180 107 160 116 156 191L150 221H233L226 188Q214 78 218 45Z",
    "M158 46C166 92 154 100 193 171Q235 113 222 46Z",
    "M169 48L193 135L216 47Z",
    "M175 48L192 65L207 48Z",
  ],
  [
    "M169 48C180 92 164 122 159 185L143 248H245L229 185Q211 99 216 48Z",
    "M166 48Q156 105 193 184Q236 97 217 48Z",
    "M169 48Q182 90 193 140Q208 76 216 48Z",
    "M177 48L193 64L208 48Z",
  ],
  [
    "M165 48Q171 142 141 245H242Q209 121 218 48Z",
    "M165 48Q159 110 192 187Q228 94 217 48Z",
    "M165 48Q174 90 192 138Q207 87 218 48Z",
    "M166 48L191 99L216 48Z",
  ],
];
function stockCoat(ctx: Ctx, img: HTMLImageElement, style: number, frame: number) {
  const level = frame ? [227, 217, 236, 224][style] : [241, 218, 242, 238][style];
  const edge = frame ? [124, 126, 121, 122][style] : [120, 120, 119, 118][style];
  const outer =
    "M8 27H376V352H271L269 294L" +
    (380 - edge) +
    " " +
    level +
    "Q192 " +
    (level + 4) +
    " " +
    edge +
    " " +
    level +
    "L109 291L107 352H8Z";
  ctx.save();
  ctx.translate(64, 80);
  ctx.clip(new Path2D(outer));
  // Limit the opening to the torso. The skirt is already in place below it.
  ctx.clip(new Path2D("M0 0H384V384H0Z " + openings[style][frame]), "evenodd");
  const size = img.width / 2;
  ctx.drawImage(img, (frame % 2) * size, Math.floor(frame / 2) * size, size, size, 0, 0, 384, 384);
  ctx.restore();
}
const sockShape = [
  "M180 616Q198 619 216 616Q208 654 209 707H183Q187 657 180 616Z M286 616Q304 619 321 616Q311 662 317 707H290Q294 661 286 616Z",
  "M185 667Q197 668 209 667L210 678Q213 681 210 687L212 697L210 706H181L182 693Q179 685 184 681Z M291 667Q303 668 315 667L316 677Q321 681 317 689Q321 695 317 701L317 706H288L289 691Q285 683 291 677Z",
];
const sockColors = ["#fff", "#272527", "#751932", "#999797"];
async function dress(ctx: Ctx, items: Piece[]) {
  const [hat, tee, jacket, skirt, socks, shoes] = items.map(
    (p) => p.index ?? ([0, 2, 4].includes(p.slot) ? 4 : 0),
  );
  const topStyle = items[1].topStyle || 0,
    closure = items[2].closure || 0,
    style = items[4].socksStyle || 0;
  const head = [0, 2, 1, 3, 4][hat];
  const [base, face, bottom, feet, coat, sockSheet, loose, ...custom] = await Promise.all([
    ...[4, head, skirt, shoes].map((i) => load("/images/" + i + ".webp")),
    jacket < 4 ? load("/images/jacket-" + jacket + ".webp") : null,
    socks < 4 ? load("/images/socks-fits.webp") : null,
    topStyle ? load("/images/untucked.webp") : null,
    ...items.map((p) => (p.pic && p.fitted ? load(p.pic) : null)),
  ]);
  const section = (im: HTMLImageElement, path: string) => {
    ctx.save();
    ctx.clip(new Path2D(path));
    ctx.drawImage(im, 0, 0, 512, 768);
    ctx.restore();
  };
  const layer = (slot: number, frame = 0) => {
    if (custom[slot]) drawLayer(ctx, custom[slot]!, slot, frame);
  };
  ctx.drawImage(base!, 0, 0, 512, 768);
  if (head !== 4) section(face!, "M100 0H412V107H100Z");
  layer(0);
  // Start with bare legs and the selected socks. Long trouser legs go above them.
  if (sockSheet) {
    ctx.drawImage(sockSheet, style * 384, 176, 384, 226, 160, 600, 192, 113);
    if (socks) tint(ctx, sockShape[style], sockColors[socks]);
  }
  layer(4, style);
  if (skirt !== 0) {
    section(bottom!, "M82 269H430V" + (skirt === 1 ? 651 : 573) + "H82Z");
    ctx.drawImage(bottom!, 386, 653, 245, 40, 199, 266, 114, 65);
    section(bottom!, "M225 269H289L298 326H214Z");
    ctx.drawImage(bottom!, 380, 656, 41, 90, 162, 269, 48, 110);
    ctx.drawImage(bottom!, 592, 656, 36, 90, 296, 269, 45, 110);
    section(base!, arms);
  }
  layer(3);
  if (custom[1]) {
    if (loose && sheetColumns(custom[1], 1) === 1)
      ctx.drawImage(freeHem(custom[1], loose), 0, 0, 512, 768);
    else layer(1, topStyle);
  } else {
    if (loose) section(loose, looseFront);
    if (tee > 0)
      tint(ctx, loose ? looseTee : teeShape, ["", "#282529", "#202738", "#f1bcc7"][tee], tee === 2);
  }
  if (coat) stockCoat(ctx, coat, jacket, closure);
  layer(2, closure);
  if (shoes !== 0) {
    const edge = [
      "",
      "M80 768V705H179Q196 690 212 706H287Q305 691 322 705H430V768Z",
      "M80 768V710H180Q198 695 214 711H286Q307 695 322 711H430V768Z",
      "M80 768V709H179Q198 688 214 709H286Q306 688 322 709H430V768Z",
    ];
    section(feet!, edge[shoes]);
    if (shoes === 2)
      tint(
        ctx,
        "M183 708Q194 701 206 709L207 711H183Z M183 715H207L208 728H182Z M293 708Q305 701 318 709L319 711H293Z M293 715H316L318 728H292Z",
        socks === 4 ? "#e5b195" : sockColors[socks],
      );
  }
  layer(5);
  // Fitted eyewear sits over the selected headwear. The bag's strap and
  // body overlap the sleeve and hip. Empty slots have no image to draw.
  const extra = async (slot: number) => {
    const piece = items[slot];
    if (piece && piece.index !== undefined && piece.index !== 4) return load(sheet(piece));
  };
  const [glasses, bag] = await Promise.all([extra(6), extra(7)]);
  if (glasses) {
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(glasses, 219, 29, 67, 56);
    ctx.restore();
  }
  layer(6);
  const handbag = custom[7] ?? bag;
  if (handbag) {
    ctx.save();
    ctx.scale(0.5, 0.5);
    drawHandbag(ctx, handbag, items[7], false, !!(coat || custom[2]));
    ctx.restore();
  }
}
export async function paint(items: Piece[], photo = "", mens?: string) {
  const c = canvas(1024, 1536),
    ctx = c.getContext("2d")!;
  ctx.scale(2, 2);
  if (photo) {
    const im = await load(photo),
      r = Math.min(512 / im.width, 768 / im.height);
    ctx.fillStyle = "#f1ebe5";
    ctx.fillRect(0, 0, 512, 768);
    ctx.drawImage(im, (512 - im.width * r) / 2, (768 - im.height * r) / 2, im.width * r, im.height * r);
  } else if (mens) await dressMens(ctx, items, mens, freeHem);
  else await dress(ctx, items);
  return c;
}
export async function reference(p: Piece) {
  const im = p.fitted ? await fittedDetail(p) : await tile(p, !!p.pic);
  // The cropped eyewear in a full-body portrait is very small. Give it
  // room on the white reference card, keeping the whole frame in view.
  const accessory = p.fitted && (p.slot === 6 || p.slot === 7);
  const scale = accessory ? Math.min(4, Math.max(1, 480 / Math.max(im.width, im.height))) : 1;
  const width = Math.round(im.width * scale),
    height = Math.round(im.height * scale);
  const pad = accessory ? Math.round(Math.max(width, height) * 0.07) : 0;
  const c = canvas(width + 2 * pad, height + 2 * pad),
    ctx = c.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(im, pad, pad, width, height);
  return c.toDataURL("image/jpeg", 0.91);
}
