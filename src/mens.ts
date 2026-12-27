import { drawHandbag } from "./handbags";
import { canvas, load } from "./bitmap";
import { sheet, type Piece } from "./catalog";
import { drawLayer, sheetColumns } from "./layers";
import { studioPortrait } from "./portrait";
import { clamp } from "./portraitFit";

type Ctx = CanvasRenderingContext2D;
type Image = HTMLImageElement;
const photo = (suffix: string) => load("/images/studio" + (suffix ? "-" + suffix : "") + ".webp");
function masked(ctx: Ctx, path: string, draw: () => void) {
  ctx.save();
  ctx.clip(new Path2D(path));
  draw();
  ctx.restore();
}
function tint(ctx: Ctx, path: string, color: string) {
  masked(ctx, path, () => {
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1024, 1536);
  });
}
// Paths use the coordinates of the 1024 × 1536 Studio portrait. The curved
// waistlines and hems stay in front of any bottom and under the jacket.
const tucked = ["L622 591Q525 622 390 591", "L620 585Q512 622 390 585", "L622 602Q507 643 390 602"];
const teeUpper =
  "M450 237C451 286 557 288 562 237L649 277C686 296 694 341 698 393L706 428Q679 439 628 442L629 420";
const teeEnd = "L380 421L380 441Q341 439 304 428L311 388Q311 314 352 284Z";
const looseRight = "Q620 506 632 583L632 627Q651 676 655 727";
const looseLeft = "Q510 761 356 726L372 650L378 619Q389 534 381 443";
const shorts =
  "M390 603Q508 647 622 602C628 646 660 672 654 785L655 941Q601 960 525 946L507 813L486 946Q405 965 354 939L356 763Q355 698 390 603Z";
const trainers =
  "M375 1393Q405 1356 432 1390L438 1478Q439 1506 390 1504Q347 1504 351 1481L369 1430Z M568 1394Q595 1357 620 1392L640 1440L654 1482Q655 1505 604 1504Q570 1504 568 1482L562 1420Z";
const caps = [
  "M390 0H622V102L562 121L564 103Q518 46 442 103L443 122L390 104Z",
  "",
  "M390 0H619V178L568 164L565 123Q508 54 444 121L435 164L390 176Z",
  "M389 0H620V119L567 129C559 52 454 54 436 128L389 124Z",
];
// Remove the sample forehead and backdrop from the hat photos. The far
// edge of the bucket hat goes behind the portrait's own ears and glasses.
const hatLayers = new Map<number, HTMLCanvasElement>();
function headwear(ctx: Ctx, source: Image, hat: number) {
  let overlay = hatLayers.get(hat);
  if (!overlay) {
    overlay = canvas(240, 180);
    const cut = overlay.getContext("2d")!;
    cut.translate(-385, 0);
    masked(cut, caps[hat], () => cut.drawImage(source, 0, 0));
    const pixels = cut.getImageData(0, 0, 240, 180),
      d = pixels.data;
    for (let k = 0; k < d.length; k += 4) {
      if (!d[k + 3]) continue;
      const y = Math.floor(k / 960);
      const skin = y > 65 && hat !== 3 ? clamp((d[k] - d[k + 1] - 12) / 11) : 0;
      d[k + 3] *= clamp((228 - d[k + 1]) / 40) * (1 - skin);
    }
    cut.putImageData(pixels, 0, 0);
    hatLayers.set(hat, overlay);
  }
  // The brim sits above the eyebrows. The sides widen slightly around
  // the temples, so hair never sticks through a narrow cap.
  ctx.save();
  if (hat === 2) {
    // Shade the underside of the brim only where the portrait backdrop
    // shows through. This keeps even the tips of the ears in front of it.
    const area = ctx.getImageData(420, 101, 171, 63),
      data = area.data;
    for (let i = 0; i < data.length; i += 4) {
      const x = Math.abs(((i / 4) % 171) - 85),
        y = Math.floor(i / (4 * 171));
      const underBrim = clamp((65 + y * 0.8 - x) / 3) * clamp((50 - y) / 3);
      const amount = clamp((data[i + 1] - 173) / 40) * clamp((x - 58) / 6) * underBrim;
      for (let ch = 0; ch < 3; ch++) data[i + ch] += amount * (22 - data[i + ch]);
    }
    ctx.putImageData(area, 420, 101);
    ctx.clip(new Path2D("M0 0H1024V180H583L583 131L566 109Q505 68 444 109L427 131L427 180H0Z"));
  }
  ctx.drawImage(overlay, 377, hat === 3 ? 3 : 0, 256, 186);
  ctx.restore();
}

const openings = [
  [
    "M263 39C277 118 287 132 261 355L249 434H363L352 348Q324 143 358 39Z",
    "M263 39C297 125 254 198 311 321C370 195 328 128 359 39Z",
    "M263 39Q288 141 312 248Q337 139 359 39Z",
    "M271 40L311 101L353 40Z",
  ],
  [
    "M258 39C303 149 276 235 260 446H361C342 278 321 175 360 39Z",
    "M258 39C294 165 264 229 311 329C362 223 334 152 360 39Z",
    "M257 39Q298 158 312 215Q337 128 360 39Z",
    "M265 39L310 99L354 39Z",
  ],
];
const coats = new Map<number, HTMLCanvasElement>();
// Each atlas has four aligned fastenings. Mask the opening once, keeping
// the selected shirt and trousers visible all the way down to the hem.
function jacket(img: Image, style: number, frame: number) {
  const key = style * 4 + frame,
    existing = coats.get(key);
  if (existing) return existing;
  const kind = style % 2,
    c = canvas(627, 627),
    ctx = c.getContext("2d")!,
    w = img.width / 2;
  const hem = kind ? [432, 418, 419, 419][frame] : [420, 407, 411, 415][frame];
  const outline =
    "M121 480L99 142L270 42Q308 68 347 42L526 132L490 480L441 475L424 365L429 " +
    hem +
    "Q313 " +
    (hem + 9) +
    " 187 " +
    hem +
    "L193 358L167 476Z";
  ctx.clip(new Path2D(outline));
  ctx.clip(new Path2D("M0 0H627V627H0Z " + openings[kind][frame]), "evenodd");
  ctx.drawImage(img, (frame % 2) * w, Math.floor(frame / 2) * w, w, w, 0, 0, 627, 627);
  const pixels = ctx.getImageData(0, 0, 627, 627),
    d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const x = (i / 4) % 627,
      y = Math.floor(i / 2508);
    const avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
    // Neutral edges blend into the backdrop. Exclude the white shirt and
    // the model's neck even if they extend just beyond the opening.
    if (
      avg > 202 ||
      (x > 270 && x < 347 && y < 76) ||
      (y < 103 && x > 260 && x < 360 && d[i] > 153 && d[i] - d[i + 2] > 32)
    ) {
      d[i + 3] = 0;
      continue;
    }
    if (style >= 2) {
      const value = avg * (kind ? 0.62 : 0.52);
      d[i] = value * (kind ? 0.69 : 1);
      d[i + 1] = value * (kind ? 0.8 : 0.98);
      d[i + 2] = value * (kind ? 1.12 : 1.02);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if (coats.size >= 6) coats.delete(coats.keys().next().value!);
  coats.set(key, c);
  return c;
}
const sockColors = ["", "#29282b", "#761d37", "#aaa7a3"];
function lowerLegs(
  ctx: Ctx,
  socks: number,
  scrunch: boolean,
  shoe: number,
  base: Image,
  bare: Image,
  denim: Image,
  casual: Image,
) {
  // Dress legs before laying the long trouser cuffs over them.
  ctx.drawImage(bare, 0, 1190, 1024, 346, 0, 1190, 1024, 346);
  // For loafers, start at the bare ankle and color only sock fabric,
  // leaving the leather tongue and vamp in front of the sock.
  if (shoe === 0) ctx.drawImage(base, 0, 1380, 1024, 156, 0, 1380, 1024, 156);
  if (socks !== 4) {
    const top = scrunch ? 1324 : 1261;
    const ankle =
      shoe === 0
        ? [
            "L434 1428C431 1389 386 1391 380 1427L377 1434",
            "L625 1436C618 1391 577 1390 568 1426L566 1434",
          ]
        : ["L431 1410H373", "L621 1410H568"];
    const mask =
      "M" +
      (scrunch ? 372 : 365) +
      " " +
      top +
      "q30 8 " +
      (scrunch ? 54 : 67) +
      " 0L425 1352L433 1380" +
      ankle[0] +
      "L379 1380Z M" +
      (scrunch ? 572 : 566) +
      " " +
      top +
      "q31 8 " +
      (scrunch ? 52 : 68) +
      " 0L619 1352L624 1380" +
      ankle[1] +
      "L571 1380Z";
    masked(ctx, mask, () => {
      for (const [x, dest] of [
        [381, 357],
        [578, 552],
      ]) {
        ctx.drawImage(casual, x, 1270, 38, 105, dest, top - 3, 92, 1444 - top);
      }
      if (scrunch) {
        for (let k = 0; k < 4; k++) {
          const y = top + 7 + k * 13,
            g = ctx.createLinearGradient(0, y, 0, y + 12);
          g.addColorStop(0, "#ffffff88");
          g.addColorStop(0.55, "#a59c925e");
          g.addColorStop(1, "#fffc");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(342, y);
          ctx.quadraticCurveTo(475, y + 8, 660, y);
          ctx.lineTo(660, y + 11);
          ctx.quadraticCurveTo(465, y + 18, 342, y + 10);
          ctx.fill();
        }
      }
    });
    if (socks) tint(ctx, mask, sockColors[socks]);
  }
  if (shoe === 2) {
    masked(ctx, "M0 1391H374Q402 1395 437 1391H559Q596 1396 630 1391H1024V1536H0Z", () =>
      ctx.drawImage(denim, 0, 0),
    );
  } else if (shoe !== 0) {
    masked(ctx, trainers, () => ctx.drawImage(bare, 0, 0));
    if (shoe === 3) tint(ctx, trainers, "#343335");
  }
}
// Fitted uploads use the same normalized S3 layer that Muse uses. Remap
// the placement to Studio anchors. No copies are uploaded or regenerated.
function custom(ctx: Ctx, img: Image, slot: number, frame = 0, loose?: HTMLCanvasElement) {
  const [sx, sy, dx, dy] = [
    [1.12, 1.08, -61, -4],
    [1.18, 1.2, -94, -40],
    [1.17, 1.12, -88, -24],
    [1.08, 1, -47, 62],
    [1.05, 1.09, -22, -152],
    [1.05, 1.14, -22, -211],
    [1.12, 1.08, -61, -4],
    [1, 1, -6, 36],
  ][slot];
  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(sx * 2, sy * 2);
  if (slot === 1 && frame === 1) {
    // Preserve the collar and crest, shorten the loose front at the hip.
    const src = loose ?? canvas(1024, 1536);
    if (!loose) {
      const b = src.getContext("2d")!;
      b.scale(2, 2);
      drawLayer(b, img, slot, frame);
    }
    ctx.drawImage(src, 0, 0, 1024, 444, 0, 0, 512, 222);
    for (let y = 444; y < 840; y += 2) {
      const taper = Math.max(0, Math.min(1, (y - 471) / 255)) * 0.24;
      ctx.drawImage(src, 0, y, 1024, 2, 254 * taper, 222 + (y - 444) * 0.32, 512 * (1 - taper), 0.85);
    }
  } else drawLayer(ctx, img, slot, frame);
  ctx.restore();
}
export async function dressMens(
  ctx: Ctx,
  items: Piece[],
  model: string,
  freeHem: (img: Image, source: Image) => HTMLCanvasElement,
) {
  const [hat, tee, coat, pants, socks, shoe] = items.map(
    (p) => p.index ?? ([0, 2, 4].includes(p.slot) ? 4 : 0),
  );
  const tuckedOut = !!items[1].topStyle,
    closure = items[2].closure ?? 0;
  const [base, denim, casual, bare, outer, head, oldHem, ...layers] = await Promise.all([
    photo(""),
    photo("jeans"),
    photo("casual"),
    photo("stone"),
    coat < 4 ? photo(coat % 2 ? "trucker" : "suede") : null,
    model.startsWith("/api/models/0/") ? studioPortrait(model) : null,
    items[1].fitted && tuckedOut ? load("/images/untucked.webp") : null,
    ...items.map((p) =>
      p.fitted && p.pic ? load(p.pic) : p.slot >= 6 && p.index !== 4 ? load(sheet(p)) : null,
    ),
  ] as const);
  ctx.save();
  ctx.scale(0.5, 0.5);
  const bottom = layers[3] ? bare : pants === 0 ? base : pants === 1 ? denim : bare;
  ctx.drawImage(bottom, 0, 0);
  lowerLegs(ctx, socks, !!items[4].socksStyle, shoe, base, bare, denim, casual);
  if (layers[4]) custom(ctx, layers[4], 4, items[4].socksStyle);
  if (layers[5]) custom(ctx, layers[5], 5);
  if (!layers[3] && pants < 2) {
    const cuffs =
      pants === 1
        ? "M0 1189H1024V1388H643Q601 1397 555 1388H448Q403 1397 358 1388H0Z"
        : "M0 1189H1024V1369H643Q604 1387 561 1369H448Q404 1387 361 1369H0Z";
    masked(ctx, cuffs, () => ctx.drawImage(bottom, 0, 0));
  }
  if (pants === 3) tint(ctx, shorts, "#333e5d");
  if (layers[3]) custom(ctx, layers[3], 3);
  ctx.drawImage(base, 0, 0, 1024, 231, 0, 0, 1024, 231);
  if (head) ctx.drawImage(head, 0, 0);
  if (hat !== 4) {
    const source = [casual, base, bare, denim][hat];
    if (head) headwear(ctx, source, hat);
    else masked(ctx, caps[hat], () => ctx.drawImage(source, 0, 0));
  }
  if (layers[0]) custom(ctx, layers[0], 0);
  if (tuckedOut && !layers[1]) {
    masked(ctx, "M274 254H749V722L658 725Q512 759 352 726L274 719Z", () => ctx.drawImage(casual, 0, 0));
  }
  if (tee > 0)
    tint(
      ctx,
      teeUpper + (tuckedOut ? looseRight + looseLeft : tucked[Math.min(2, pants)]) + teeEnd,
      ["", "#2f2e30", "#202942", "#939d8a"][tee],
    );
  if (layers[1])
    custom(
      ctx,
      layers[1],
      1,
      items[1].topStyle,
      tuckedOut && oldHem && sheetColumns(layers[1], 1) === 1 ? freeHem(layers[1], oldHem) : undefined,
    );
  if (outer) ctx.drawImage(jacket(outer, coat, closure), 128, 160, 768, 768);
  if (layers[2]) custom(ctx, layers[2], 2, closure);
  if (layers[6]) {
    if (items[6].fitted) custom(ctx, layers[6], 6);
    else ctx.drawImage(layers[6], 430, 57, 151, 127);
  }
  if (layers[7]) drawHandbag(ctx, layers[7], items[7], true, !!(outer || layers[2]));
  ctx.restore();
}
