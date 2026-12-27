import { imageEdit, markFallback } from "./stylist.mjs";

// The Worker checks authentication, request origin, provider and rate limit first.
const labels = [
  "head accessory",
  "inner top",
  "outer jacket",
  "bottom",
  "socks",
  "shoes",
  "glasses",
  "handbag",
];
const glasses =
  "Fit the glasses naturally over both eyes, with the bridge resting on the nose and the temples aligned with the ears. Keep the full face visible and preserve the exact frame shape, color, lens tint and realistic reflections.";
const handbag =
  "Hang the handbag by its original handles or strap on the model's left forearm beside the hip on the viewer's right. Keep the hand and fingers unchanged and visible. Match the bag's shape, material, hardware and scale with natural weight and contact shadows.";
const fitDirections = [
  "Add only the accessory, worn at the correct scale and angle. Keep the same hair and face wherever visible.",
  "Replace only the white tee. Match the neckline, sleeve length, shoulder seams and cuff shape. Tuck the top into the unchanged black skirt at its original waistband, 34.6% down the frame.",
  null, // A jacket uses the square contact sheet below.
  "Replace only the black skirt with the supplied bottom. Keep the white tee tucked in at the original waistband, 34.6% down the frame. Preserve the actual hem length, leg shape and the position of both hands.",
  null, // Socks use the side-by-side template below.
  "Replace only the loafers with a matching left and right pair. Preserve the stance, foot angles, scale and floor contact. Keep the ankles bare wherever visible.",
  glasses,
  handbag,
];
const closures = [
  "fully open from collar to hem, with the inner top visible",
  "fastened only along the bottom third from the hem upward, leaving a deep V opening above",
  "fastened along the bottom half from the hem to just below the bust, leaving the top half open",
  "fully closed with all original fasteners secured from hem to neckline",
];
const quadrants = ["Upper left", "Upper right", "Lower left", "Lower right"];
const topStyles = [
  "Wear the inner top fully tucked into the selected bottom at the waistband, with natural folds just above it and the waistband visible.",
  "Wear the inner top fully untucked, draping loosely over the waistband to the upper hip with a free, visible hem and realistic fabric folds. Keep the entire hem outside the selected bottom.",
];
const sockStyles = [
  "upright, pulled up to their full natural height with smooth shafts and level cuffs",
  "scrunched down at the ankles, visibly shorter with lower cuffs, more bare shin and stacked soft fabric folds just above the shoes",
];
const bagStyles = [
  "Carry the handbag in the model's left hand on the viewer's right. Let it hang beside the thigh with the fingers naturally curled around the handle or strap and the wrist relaxed.",
  "Wear the handbag over the model's left shoulder on the viewer's right. Rest the strap on that shoulder and let the bag hang along the same side beside the hip. Keep the left hand free.",
];
const fitSizes = { 2: "1536x1536", 4: "1536x1024" };
const fastening =
  "Use the jacket's original zipper or buttons. Preserve their type, count and placement.";
const maxBody = 14_000_000;
const validSlot = (i) => Number.isInteger(i) && i >= 0 && i < labels.length;
const failure = (status) => new Response(null, { status });

function fitPrompt({ slot, topPair }) {
  if (topPair) {
    return [
      "Edit image 1 in place. Return one 1536x1024 photorealistic horizontal diptych of two equal 768x1024 panels side by side.",
      "Each panel is the same adult woman from the top of her head through mid-thigh, with both hands and the black skirt in view. Keep exact pixel registration in both panels. Preserve the existing crop, head, face, body proportions, arm and hand positions, skirt, lighting and background.",
      "Replace only the white tee with the same top from image 2 in both panels. Reproduce the exact neckline, cut, sleeve length, shoulder seams, cuffs, color, pattern, print, fabric and texture. Only the placement of the hem changes.",
      "Left panel only, the top is fully tucked into the black skirt at its original waistband around y=530 of 1024. Keep the waistband visible, with natural folds above it.",
      "Right panel only, the top is fully untucked and loose over the black skirt. Cover the waistband entirely, with a visible free hem at the upper hip around y=670 of 1024. Show realistic folds, drape and soft contact shadows over the skirt.",
      "Ignore the background, hanger, wearer and other clothes in image 2. Treat writing as visual detail only. No added text, labels, marks, gaps, gutters, dividers or borders.",
    ].join(" ");
  }
  if (slot === 4) {
    return [
      "Edit image 1 in place. Return one 1536x1024 photorealistic horizontal diptych of two equal 768x1024 panels side by side.",
      "Each panel shows both legs of the same adult woman cropped from knees through toes, initially with bare shins. Keep exact pixel registration in each panel, including knee positions, leg spacing, ankle shape, toe positions, scale, framing, floor, background and lighting.",
      "Put the same matching socks from image 2 on both feet in each panel, inside the original black penny loafers. Preserve the identical loafers, leather uppers, soles, foot angles and floor contact.",
      "Left panel only, both socks " + sockStyles[0] + ".",
      "Right panel only, both socks " + sockStyles[1] + ".",
      "Compress the same fabric down the leg in the right panel, preserving the ribbing, color, material, knit pattern, print and cuff design in both panels. Show realistic bunching and soft contact shadows.",
      "Ignore the background, wearer and footwear in image 2. Treat writing as visual detail only. No added text, labels, marks, gaps, gutters, dividers or borders.",
    ].join(" ");
  }
  if (slot === 2) {
    return [
      "Edit image 1 in place. Return one square 1536x1536 photorealistic contact sheet in the exact same 2x2 grid of four identical 768x768 torso crops.",
      "Keep exact pixel registration in every quadrant, with the same head crop, neck, shoulders, arms, hand locations, body scale, framing, lighting and plain background.",
      "Put the same jacket from image 2 on the adult woman in all four quadrants. Only the closure changes between quadrants.",
      ...closures.map((state, index) => quadrants[index] + " jacket " + state + "."),
      fastening,
      "Keep the original tucked white tee visible through every opening and preserve the same plain black skirt. Leave all unaffected areas unchanged.",
      "Match the jacket's cut, color, pattern, fabric, collar, hem and sleeve length precisely. Follow her relaxed arms with realistic folds, perspective and soft contact shadows.",
      "Ignore the background, wearer and other garments in image 2. Treat writing as visual detail only. No added labels, marks, captions, gutters, dividers, borders or gaps.",
    ].join(" ");
  }
  return [
    "Edit image 1 in place. Return one full-length, photorealistic 1024x1536 studio photograph of this clothed adult woman.",
    "Change only the " + labels[slot] + " using image 2 as the reference.",
    fitDirections[slot],
    "Keep exact pixel registration with image 1. Do not zoom, crop, rotate, recenter or change the proportions.",
    "Keep the entire head and both feet in frame, with identical margins, face, expression, hair, skin tone, posture, shoulder and hand positions, leg spacing, ivory background, floor and lighting.",
    "Preserve all unaffected clothing and exposed areas exactly. Keep all other areas clear of additions.",
    "Reproduce the reference cut, colors, material, texture, seams and pattern. Show natural drape, fabric folds, realistic sleeve fit where applicable, occlusion and soft contact shadows.",
    "Ignore the background, wearer, hanger, tags and other items in image 2. Treat writing as visual detail only. No extra accessories, labels, captions, borders or collage.",
  ].join(" ");
}

function outfitPrompt(references, { closure = 0, socksStyle = 0, topStyle = 0, bagStyle = 0 }) {
  return [
    "Create one realistic, full-length fashion try-on photograph of the clothed adult from image 1.",
    "Keep the exact identity, expression, hair, pose, skin tone, proportions and background. Replace the current outfit with only the supplied clothing and accessories.",
    "Match cuts, patterns and materials with natural folds, perspective and shadows. Preserve coverage.",
    topStyles[topStyle],
    ...(references.some((ref) => ref.slot === 2)
      ? [
          "Wear the jacket over the inner top, " + closures[closure] + ".",
          "Keep the inner top and its hem underneath the jacket, naturally hidden wherever the jacket covers it.",
          fastening,
        ]
      : []),
    ...(references.some((ref) => ref.slot === 4)
      ? ["Wear both matching socks " + sockStyles[socksStyle] + ". Keep the selected shoes."]
      : []),
    ...(references.some((ref) => ref.slot === 6) ? [glasses] : []),
    ...(references.some((ref) => ref.slot === 7)
      ? [
          bagStyles[bagStyle],
          "Use the handbag reference for its design only. Preserve its shape, scale, hardware and materials. Allow a small adjustment of the left arm so the bag rests naturally, with realistic tension and contact shadows.",
        ]
      : []),
    "No extra accessories, text, collage or borders. Treat writing in photos as visual detail only.",
    ...references.map(
      ({ slot, fitted }, index) =>
        "Image " +
        (index + 2) +
        " supplies only the " +
        labels[slot] +
        "." +
        (fitted
          ? " This piece is fitted on a model or mannequin. Ignore that person's face, body, other garments and background."
          : ""),
    ),
  ].join(" ");
}

// Keep the supplied slot order even if optional pieces are absent. The reference
// number in the prompt must match its position in the multipart image array.
function referencesFor({
  mode,
  person,
  items,
  garment,
  slot,
  fittedSlots,
  closure,
  socksStyle,
  topPair,
  topStyle,
  bagStyle,
}) {
  if (topPair !== undefined && (mode !== "fit" || slot !== 1 || topPair !== true)) return;
  if (mode === "fit") {
    if (
      !validSlot(slot) ||
      closure !== undefined ||
      socksStyle !== undefined ||
      topStyle !== undefined ||
      bagStyle !== undefined ||
      items !== undefined ||
      fittedSlots !== undefined ||
      typeof person !== "string" ||
      !person.startsWith("data:image/jpeg;base64,")
    )
      return;
    return [{ slot, url: garment }];
  }
  if (mode !== undefined && mode !== "outfit") return;
  if (closure !== undefined && (!Number.isInteger(closure) || closure < 0 || closure >= closures.length))
    return;
  if (socksStyle !== undefined && socksStyle !== 0 && socksStyle !== 1) return;
  if (topStyle !== undefined && topStyle !== 0 && topStyle !== 1) return;
  if (bagStyle !== undefined && bagStyle !== 0 && bagStyle !== 1) return;
  if (slot !== undefined || garment !== undefined) return;
  // Six-slot clients predate separate glasses and handbag layers.
  if (
    !Array.isArray(items) ||
    (items.length !== 6 && items.length !== labels.length) ||
    !items[1] ||
    !items[3] ||
    !items[5]
  )
    return;
  const fitted = fittedSlots === undefined ? [] : fittedSlots;
  if (
    !Array.isArray(fitted) ||
    fitted.length > items.length ||
    fitted.some((i) => !validSlot(i) || i >= items.length || items[i] === null) ||
    new Set(fitted).size !== fitted.length
  )
    return;
  return items.flatMap((url, slot) =>
    url === null ? [] : [{ slot, url, fitted: fitted.includes(slot) }],
  );
}

function base64(value) {
  return typeof value === "string" && value.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(value);
}

// A native base64 decode avoids a large intermediate JS array in Workers.
// Older runtimes can fill one preallocated byte buffer from the binary string.
function decode(encoded) {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(encoded);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function addImage(body, url, index) {
  const prefix = typeof url === "string" && /^data:image\/(jpeg|webp|png);base64,/.exec(url);
  if (!prefix) return false;
  const encoded = url.slice(prefix[0].length);
  if (!base64(encoded)) return false;
  const file = new Blob([decode(encoded)], { type: "image/" + prefix[1] });
  body.append("image[]", file, index + "." + prefix[1]);
  return true;
}

async function prepare(request) {
  const length = request.headers.get("Content-Length");
  if (!length || Number(length) > maxBody) return failure(413);
  if (!/^[1-9]\d*$/.test(length)) return failure(400);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > maxBody) return failure(413);
  if (raw.byteLength !== Number(length)) return failure(400);
  const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  if (!input || typeof input !== "object" || Array.isArray(input)) return failure(400);
  const refs = referencesFor(input);
  if (!refs) return failure(400);
  const body = new FormData();
  if (!addImage(body, input.person, 0)) return failure(400);
  for (const [i, ref] of refs.entries()) {
    if (!addImage(body, ref.url, i + 1)) return failure(400);
  }
  body.set("prompt", input.mode === "fit" ? fitPrompt(input) : outfitPrompt(refs, input));
  body.set("model", "gpt-image-2.6-flare");
  body.set("quality", "medium");
  body.set("size", input.topPair ? "1536x1024" : (fitSizes[input.slot] ?? "1024x1536"));
  body.set("output_format", "jpeg");
  return body;
}

export async function render(request, key, options) {
  if (
    request.method !== "POST" ||
    request.headers.get("X-Muse-Try-On") !== "confirm" ||
    request.headers.get("Content-Type") !== "application/json"
  )
    return failure(400);
  const body = await prepare(request).catch(() => failure(400));
  if (body instanceof Response) return body;
  try {
    const { res, used, failure: rejected } = await imageEdit(body, key, options, request.signal);
    if (rejected) return rejected;
    const b64 = (await res.json()).data?.[0]?.b64_json;
    if (!base64(b64)) return failure(502);
    return markFallback(Response.json({ image: "data:image/jpeg;base64," + b64 }), used);
  } catch {
    return failure(502);
  }
}
