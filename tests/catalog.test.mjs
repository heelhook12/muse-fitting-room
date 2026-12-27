import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  available,
  bagStyles,
  choices,
  collection,
  expandSelection,
  fresh,
  groups,
  outfit,
  resolve,
  sheet,
  starter,
  styled,
  tileCell,
  tryOnKey,
} from "../src/catalog.ts";

test("Both wardrobes resolve their own sample pieces, controls and empty layers", () => {
  for (const who of ["studio", "muse"]) {
    const items = styled([], { ...fresh, topStyle: 1, closure: 2, socksStyle: 1 }, who);
    assert.deepEqual(
      items.map((p) => p.id),
      starter,
    );
    assert.equal(items[1].topStyle, 1);
    assert.equal(items[2].closure, 2);
    assert.equal(items[4].socksStyle, 1);
    assert.equal(items[3].name, who === "studio" ? "Charcoal trousers" : "Tailored mini skirt");
    assert.equal(items[6].index, 4);
    assert.equal(items[7].index, 4);
    assert.equal(collection(who).length, 27);
    for (const slot of groups.keys()) {
      const pieces = choices([], slot, who);
      assert(pieces.every((p) => p.slot === slot && p.name));
      assert(new Set(pieces.map((p) => p.id)).size === pieces.length);
    }
  }
});
test("both models can carry every sample and fitted handbag in either position", () => {
  assert.deepEqual(bagStyles, ["In hand", "Over shoulder"]);
  assert.equal(fresh.bagStyle, 0);
  const uploaded = Object.freeze({
    id: "shared-bag",
    slot: 7,
    wardrobe: "both",
    name: "My bag",
    fitted: true,
    pic: "/one-asset",
  });
  for (const who of ["studio", "muse"]) {
    for (const bag of choices([uploaded], 7, who)) {
      const ids = starter.with(7, bag.id);
      for (const bagStyle of [0, 1]) {
        const items = styled([uploaded], { ...fresh, ids, bagStyle }, who);
        assert.equal(items[7].id, bag.id);
        assert.equal(items[7].bagStyle, bag.index === 4 ? undefined : bagStyle);
        assert(items.slice(0, 7).every((piece) => piece.bagStyle === undefined));
        if (bag.fitted) assert.equal(items[7].pic, uploaded.pic);
      }
      assert.equal(bag.bagStyle, undefined);
    }
  }
});

test("carry position survives separate wearer selections and undo, defaulting old selections to in hand", () => {
  const ids = starter.with(7, "7-0");
  const oldSelection = { ids, topStyle: 1, closure: 2, socksStyle: 1 };
  const hand = outfit(oldSelection);
  const shoulder = outfit({ ...hand, bagStyle: 1 });
  const restored = JSON.parse(JSON.stringify({ ...shoulder, otherOutfit: hand }));
  assert.equal(styled([], restored, "muse")[7].bagStyle, 1);
  assert.equal(styled([], restored.otherOutfit, "studio")[7].bagStyle, 0);
  assert.equal(styled([], oldSelection, "muse")[7].bagStyle, 0);
  assert.deepEqual(hand, { ...oldSelection, bagStyle: 0 });
  assert.deepEqual(outfit(restored), shoulder);
});

test("AI photos match only the same carry position and never reuse old forearm renders", () => {
  for (const model of ["muse", "studio", "approved-photo"]) {
    const legacyLook = { ids: starter.with(7, "7-1") };
    const hand = outfit({ ...fresh, ...legacyLook });
    const shoulder = { ...hand, bagStyle: 1 };
    const keys = [legacyLook, hand, shoulder].map((look) => tryOnKey(model, look));
    assert.equal(new Set(keys).size, 3);
    assert.equal(tryOnKey(model, { ...legacyLook, bagStyle: 1 }), keys[2]);
    assert.notEqual(tryOnKey(model, { ...shoulder, ids: starter.with(7, "7-0") }), keys[2]);
    assert.equal(tryOnKey(model, { ids: starter }), tryOnKey(model, { ...fresh, bagStyle: 1 }));
  }
});
test("Each ready-to-wear item has a local asset and an in-bounds product tile", () => {
  for (const who of ["studio", "muse"])
    for (const piece of collection(who)) {
      const file = sheet(piece);
      assert(file.startsWith("/images/"));
      assert(existsSync(new URL("../public" + file, import.meta.url)), file);
      if (piece.slot < 6) {
        const { left, top, width, height } = tileCell(piece);
        assert(
          left >= 0 && top >= 0 && width > 0 && height > 0 && left + width <= 1 && top + height <= 1,
        );
      }
    }
});
test("Switching collections keeps shared items available and respects wardrobe assignments", () => {
  const shared = { slot: 1, id: "shared", name: "Jersey", wardrobe: "both", fitted: true };
  const personal = { slot: 2, id: "personal", name: "Overshirt", wardrobe: "studio", fitted: true };
  const ids = expandSelection(["0-1", shared.id, personal.id, "3-1", "none4", "5-1"]);
  for (const who of ["muse", "studio"]) {
    const items = resolve(
      [shared, personal].filter((p) => available(p, who)),
      ids,
      who,
    );
    assert.equal(items[1], shared);
    assert.equal(items[2] === personal, who === "studio");
    assert.equal(items[0].index, 4);
    assert.equal(items[6].name, "Tortoise sunglasses");
    assert.equal(items[5].name, who === "studio" ? "White tennis shoes" : "Court sneakers");
  }
});
