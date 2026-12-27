export const groups = [
  "Accessories",
  "Tops",
  "Outerwear",
  "Bottoms",
  "Socks",
  "Shoes",
  "Glasses",
  "Handbags",
] as const;
export const singular = [
  "Accessory",
  "Top",
  "Outerwear",
  "Bottoms",
  "Socks",
  "Shoes",
  "Glasses",
  "Handbag",
];
export const pieces = [
  ["Washed cap", "Tortoise sunglasses", "Wool beret", "Ribbed beanie"],
  ["Classic white tee", "Black baby tee", "Breton tee", "Blush tee"],
  ["Suede bomber", "Denim jacket", "Leather bomber", "Cable cardigan"],
  ["Tailored mini skirt", "Straight jeans", "Pleated shorts", "Plaid skirt"],
  ["Ivory crew socks", "Black crew socks", "Burgundy socks", "Grey marl socks"],
  ["Penny loafers", "Court sneakers", "Mary Janes", "Suede loafers"],
  ["Tortoise sunglasses", "Gold wire frames"],
  ["Cognac top handle", "Oxblood crescent"],
];
const menswear = [
  ["Navy ball cap", "", "Black bucket hat", "Taupe beanie"],
  ["White crew tee", "Charcoal tee", "Navy tee", "Sage tee"],
  ["Suede Harrington", "Denim trucker", "Black suede jacket", "Indigo trucker"],
  ["Charcoal trousers", "Straight jeans", "Stone chino shorts", "Navy chino shorts"],
  pieces[4],
  ["Penny loafers", "White tennis shoes", "Suede Chelsea boots", "Black tennis shoes"],
  pieces[6],
  pieces[7],
];
export const emptyLabels = [
  "No accessory",
  "",
  "No jacket",
  "",
  "No socks",
  "",
  "No glasses",
  "No handbag",
];
export type Adjust = { x: number; y: number; w: number; h: number };
export type Wearer = "studio" | "muse";
export type Wardrobe = Wearer | "both";
export const wardrobeNames = { studio: "Studio", muse: "Muse", both: "Both models" };
export type Piece = {
  mens?: boolean;
  wardrobe?: Wardrobe;
  id: string;
  slot: number;
  name: string;
  pic?: string;
  fitted?: boolean;
  closure?: number;
  socksStyle?: number;
  bagStyle?: number;
  topStyle?: number;
  source?: string;
  index?: number;
};
export type Look = {
  wearer?: Wearer;
  id: string;
  name: string;
  ids: string[];
  image: string;
  date: number;
  ai: boolean;
  mens?: boolean;
  closure?: number;
  socksStyle?: number;
  bagStyle?: number;
  topStyle?: number;
  modelId?: string;
};
export type Library = {
  mine: Piece[];
  looks: Look[];
  photo: string;
  personal: boolean;
  selected?: string;
  closure: number;
  socksStyle: number;
  bagStyle?: number;
  topStyle: number;
  wearer?: Wearer;
  otherOutfit?: Outfit;
  modelId?: string;
  ids: string[];
  fits: Record<string, Adjust>;
};
export type Outfit = Pick<Library, "ids" | "topStyle" | "closure" | "socksStyle" | "bagStyle">;
export function outfit({ ids, topStyle, closure, socksStyle, bagStyle = 0 }: Outfit): Outfit {
  return { ids, topStyle, closure, socksStyle, bagStyle };
}
export const bagStyles = ["In hand", "Over shoulder"] as const;
export function tryOnKey(
  modelId: string | undefined,
  { ids, topStyle = 0, closure = 0, socksStyle = 0, bagStyle }: Pick<Look, keyof Outfit>,
) {
  // Older AI photos placed bags on the forearm. Keep the saved photo but
  // never reuse it for either new carry position. No bag means no style.
  const carry = ids[7] && ids[7] !== "none7" ? (bagStyle ?? "legacy") : null;
  return JSON.stringify([modelId, ids, topStyle, closure, socksStyle, carry]);
}
export function available(p: Piece, who: Wearer) {
  return !p.wardrobe || p.wardrobe === "both" || p.wardrobe === who;
}
export const samples: Piece[] = pieces.flatMap((group, slot) =>
  group
    .map((name, index) => ({ name, index, id: slot + "-" + index, slot }))
    .filter((p) => p.id !== "0-1"),
);
// A selection consists of its wearer and slot IDs. Keeping the same ID
// positions preserves prior outfits, undo history and the shared accessory IDs.
const mensSamples = samples.map((piece) => ({
  ...piece,
  mens: true,
  name: menswear[piece.slot][piece.index!],
}));
export const collection = (who: Wearer) => (who === "studio" ? mensSamples : samples);
export const starter = groups.map((_, i) => (i >= 6 ? "none" + i : i + "-0"));
export function expandSelection(ids: string[]) {
  if (ids.length === groups.length) return ids;
  const next = starter.map((id, i) => ids[i] ?? id);
  // Old sunglasses used the headwear slot.
  if (next[0] === "0-1") {
    next[0] = "none0";
    next[6] = "6-0";
  }
  return next;
}
export function styled(mine: Piece[], outfit: Outfit, who: Wearer) {
  const { ids, topStyle, closure, socksStyle, bagStyle = 0 } = outfit;
  return resolve(mine, ids, who).map((p) =>
    p.slot === 1
      ? { ...p, topStyle }
      : p.slot === 2
        ? { ...p, closure }
        : p.slot === 4
          ? { ...p, socksStyle }
          : p.slot === 7 && p.index !== 4
            ? { ...p, bagStyle }
            : p,
  );
}
export const fresh: Library = {
  mine: [],
  looks: [],
  photo: "",
  personal: false,
  closure: 0,
  socksStyle: 0,
  bagStyle: 0,
  topStyle: 0,
  selected: undefined,
  wearer: undefined,
  otherOutfit: undefined,
  ids: starter,
  fits: {},
};
export function choices(mine: Piece[], slot: number, who: Wearer) {
  const items = [...collection(who), ...mine].filter((p) => p.slot === slot);
  if (emptyLabels[slot]) items.push({ id: "none" + slot, name: emptyLabels[slot], slot, index: 4 });
  return items;
}
export function resolve(mine: Piece[], ids: string[], who: Wearer = "muse") {
  return groups.map((_, i) => {
    const items = choices(mine, i, who);
    return items.find((p) => p.id === ids[i]) || items[0];
  });
}
export function tileCell(p: Piece) {
  const i = p.index ?? 0;
  if (p.mens && p.slot === 0)
    return { left: (i % 2) / 2, top: Math.floor(i / 2) / 2, width: 0.5, height: 0.5 };
  if (p.mens && [1, 2, 3, 5].includes(p.slot)) {
    const edges = [0, 0.25, 0.5, 0.79, 1],
      row = p.slot === 5 ? 3 : p.slot - 1;
    return { left: i / 4, top: edges[row], width: 0.25, height: edges[row + 1] - edges[row] };
  }
  const rows = p.slot < 4 ? 4 : 2;
  return { left: i / 4, top: (p.slot % 4) / rows, width: 0.25, height: 1 / rows };
}
export function sheet(p: Piece) {
  if (p.mens && p.slot === 0) return "/images/studio-hats.webp";
  if (p.mens && [1, 2, 3, 5].includes(p.slot)) return "/images/studio-catalog.webp";
  if (p.slot >= 6) return "/images/extra-" + p.id + ".webp";
  return p.slot < 4 ? "/images/wardrobe.webp" : "/images/footwear.webp";
}
