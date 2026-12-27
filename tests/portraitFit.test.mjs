import test from "node:test";
import assert from "node:assert/strict";
import { portraitFit, neckOpacity } from "../src/portraitFit.ts";

// Synthetic scan lines only. No personal images or saved measurements.
function frame(center, crown, collar, width, backdrop) {
  const d = new Uint8ClampedArray(1024 * 410 * 4);
  for (let row = 0; row < 410; row++) {
    const radius = row < collar - 38 ? width / 2 : width / 3;
    for (let x = 0; x < 1024; x++) {
      const subject = Math.abs(x - center) <= radius && row >= crown;
      const color = !subject
        ? backdrop
        : row > collar
          ? [240, 245, 248, 255]
          : row < crown + 40
            ? [26, 24, 22, 255]
            : [189, 140, 102, 255];
      d.set(color, (row * 1024 + x) * 4);
    }
  }
  return d;
}

test("A warm backdrop stays out of the face box and the shirt anchors to Studio", () => {
  for (const [center, crown, collar, width] of [
    [492, 32, 272, 144],
    [530, 80, 360, 172],
    [507, 20, 222, 126],
  ]) {
    const { scale, dx, dy } = portraitFit(frame(center, crown, collar, width, [246, 222, 202, 255]));
    assert(Math.abs(center * scale + dx - 505) <= 0.51);
    assert(Math.abs(collar * scale + dy - 264) <= 0.51);
    assert(crown * scale + dy > 10);
    assert(width * scale <= 150);
  }
});
test("The centre of the jaw remains opaque while both edges fade before the collar", () => {
  assert.equal(neckOpacity(505, 243), 1);
  assert.equal(neckOpacity(505, 262), 0);
  assert.equal(neckOpacity(455, 234), 0);
  assert.equal(neckOpacity(555, 234), 0);
  for (let x = 420; x <= 590; x++) {
    let last = 1;
    for (let y = 210; y <= 274; y++) {
      const a = neckOpacity(x, y);
      assert(a >= 0 && a <= last);
      last = a;
    }
    assert.equal(last, 0);
  }
});
test("An empty frame cannot be mistaken for an aligned portrait", () => {
  assert.throws(() => portraitFit(new Uint8ClampedArray(1024 * 410 * 4)), /align/);
});
