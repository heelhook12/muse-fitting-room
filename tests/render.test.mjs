import test from "node:test";
import assert from "node:assert/strict";
import { render } from "../server/render.mjs";

// Synthetic payloads exercise transport and reference ordering without personal
// photos or a live call to a paid model.
const uri = (type, contents) => "data:image/" + type + ";base64," + btoa(contents);
const person = uri("jpeg", "sample-model");
const garment = uri("png", "sample-piece");
const shoes = uri("webp", "sample-shoes");
const result = btoa("test-output");
const fit = { mode: "fit", slot: 1, person, garment };
const outfit = { person, items: [null, garment, null, garment, null, shoes] };
function call(input, overrides = {}) {
  const body = typeof input === "string" ? input : JSON.stringify(input);
  const headers = {
    "Content-Type": "application/json",
    "Content-Length": String(Buffer.byteLength(body)),
    "X-Muse-Try-On": "confirm",
    ...overrides,
  };
  return render(
    new Request("https://example.test/api/render", { method: "POST", headers, body }),
    "mock-key",
  );
}
function upstream(t) {
  return t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [{ b64_json: result }], ignored: "provider metadata" }),
  );
}

test("Single-piece fitting sends exactly two images with slot-specific placement instructions", async (t) => {
  const fetch = upstream(t);
  const instructions = [
    /accessory.*angle/,
    /Tuck the top.*34\.6%/,
    /same jacket.*four quadrants/,
    /Replace only the black skirt.*34\.6%/,
    /socks.*both feet.*loafers/,
    /Replace only the loafers.*floor contact/,
    /glasses naturally over both eyes.*full face visible.*lens tint/,
    /handbag.*model's left forearm.*hip on the viewer's right.*hand and fingers unchanged/,
  ];
  for (const [slot, expected] of instructions.entries()) {
    const res = await call({ ...fit, slot, extra: "untrusted caption" });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { image: "data:image/jpeg;base64," + result });
    const [url, options] = fetch.mock.calls[slot].arguments;
    assert.equal(url, "https://api.openai.com/v1/images/edits");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, "Bearer mock-key");
    const { body } = options;
    assert.equal(body.get("model"), "gpt-image-2.6-flare");
    assert.equal(body.get("size"), slot === 2 ? "1536x1536" : slot === 4 ? "1536x1024" : "1024x1536");
    assert.equal(body.get("quality"), "medium");
    assert.equal(body.get("output_format"), "jpeg");
    const files = body.getAll("image[]");
    assert.deepEqual(
      files.map((f) => f.type),
      ["image/jpeg", "image/png"],
    );
    assert.deepEqual(await Promise.all(files.map((f) => f.text())), ["sample-model", "sample-piece"]);
    const prompt = body.get("prompt");
    assert.match(prompt, expected);
    assert.match(prompt, /exact pixel registration/);
    if (slot !== 2 && slot !== 4) assert.match(prompt, /entire head and both feet/);
    assert.match(prompt, /Ignore the background/);
    assert.doesNotMatch(prompt, /untrusted caption/);
  }
  assert.equal(fetch.mock.callCount(), 8);
});

test("Glasses and handbag can each be worn with or without the other or a head accessory", async (t) => {
  const fetch = upstream(t);
  const frames = uri("jpeg", "glasses");
  const bag = uri("png", "handbag");
  for (const head of [null, garment]) {
    for (const glasses of [null, frames]) {
      for (const handbag of [null, bag]) {
        const items = [head, garment, garment, garment, garment, shoes, glasses, handbag];
        const fittedSlots = [6, 7].filter((slot) => items[slot]);
        const res = await call({ person, items, fittedSlots });
        assert.equal(res.status, 200);
        const { body } = fetch.mock.calls.at(-1).arguments[1];
        assert.equal(body.get("size"), "1024x1536");
        const files = body.getAll("image[]");
        assert.deepEqual(
          await Promise.all(files.map((file) => file.text())),
          [person, ...items].filter(Boolean).map((url) => atob(url.split(",")[1])),
        );
        const prompt = body.get("prompt");
        assert.equal(prompt.includes("head accessory"), !!head);
        assert.equal(prompt.includes("glasses"), !!glasses);
        assert.equal(prompt.includes("handbag"), !!handbag);
        const number = head ? 8 : 7;
        if (glasses) {
          assert.match(prompt, /glasses naturally over both eyes.*full face visible/);
          assert(
            prompt.includes("Image " + number + " supplies only the glasses. This piece is fitted"),
          );
        }
        if (handbag) {
          assert.match(prompt, /model's left hand.*viewer's right.*fingers naturally curled/);
          assert(
            prompt.includes(
              "Image " +
                (number + Number(!!glasses)) +
                " supplies only the handbag. This piece is fitted",
            ),
          );
        }
      }
    }
  }
  assert.equal(fetch.mock.callCount(), 8);
});

test("Outfits default to a hand carry and can switch to a shoulder carry using the same bag", async (t) => {
  const fetch = upstream(t);
  const items = [...outfit.items, null, uri("jpeg", "one-bag")];
  for (const bagStyle of [undefined, 0, 1]) {
    const res = await call({ mode: "outfit", person, items, fittedSlots: [7], bagStyle });
    assert.equal(res.status, 200);
    const { body } = fetch.mock.calls.at(-1).arguments[1];
    assert.equal(body.get("size"), "1024x1536");
    const files = body.getAll("image[]");
    assert.equal(files.length, 5);
    assert.equal(await files[4].text(), "one-bag");
    const prompt = body.get("prompt");
    assert.match(prompt, /Image 5 supplies only the handbag\. This piece is fitted/);
    assert.doesNotMatch(prompt, /left forearm/);
    if (bagStyle === 1) {
      assert.match(prompt, /over the model's left shoulder on the viewer's right.*left hand free/);
      assert.doesNotMatch(prompt, /in the model's left hand/);
    } else {
      assert.match(prompt, /in the model's left hand on the viewer's right.*beside the thigh/);
      assert.doesNotMatch(prompt, /over the model's left shoulder/);
    }
  }
  for (const items of [outfit.items, [...outfit.items, null, null]]) {
    assert.equal((await call({ person, items, bagStyle: 1 })).status, 200);
    assert.doesNotMatch(fetch.mock.calls.at(-1).arguments[1].body.get("prompt"), /handbag|left shoulder/);
  }
});

test("Top pair requests one registered diptych and retains portrait fitting for legacy clients", async (t) => {
  const fetch = upstream(t);
  const template = uri("jpeg", "two-head-through-thigh-crops");
  const res = await call({ ...fit, person: template, topPair: true });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { image: "data:image/jpeg;base64," + result });
  assert.equal(fetch.mock.callCount(), 1);
  const { body } = fetch.mock.calls[0].arguments[1];
  const files = body.getAll("image[]");
  assert.equal(files.length, 2);
  assert.equal(await files[0].text(), "two-head-through-thigh-crops");
  assert.equal(await files[1].text(), "sample-piece");
  assert.equal(body.get("size"), "1536x1024");
  const prompt = body.get("prompt");
  assert.match(prompt, /horizontal diptych.*two equal 768x1024 panels side by side/);
  assert.match(prompt, /top of her head through mid-thigh.*both hands.*black skirt/);
  assert.match(prompt, /exact pixel registration.*arm and hand positions/);
  assert.match(prompt, /same top.*both panels.*neckline.*sleeve length.*pattern.*texture/);
  assert.match(prompt, /Left panel only[^.]*fully tucked[^.]*waistband[^.]*y=530/);
  assert.match(prompt, /Right panel only[^.]*fully untucked.*visible free hem.*y=670.*realistic folds/);
  assert.match(prompt, /No added text.*gutters/);
  assert.doesNotMatch(prompt, /full-length|34\.6%|quadrant|penny loafers/);

  assert.equal((await call(fit)).status, 200);
  const legacy = fetch.mock.calls[1].arguments[1].body;
  assert.equal(legacy.get("size"), "1024x1536");
  assert.match(legacy.get("prompt"), /Tuck the top.*34\.6%/);
  assert.doesNotMatch(legacy.get("prompt"), /diptych|untucked/);
});

test("Outfit tops default tucked and keep the selected style under every jacket closure", async (t) => {
  const fetch = upstream(t);
  const items = [null, garment, garment, garment, garment, shoes];
  for (const topStyle of [undefined, 0, 1]) {
    for (const closure of [0, 1, 2, 3]) {
      const res = await call({ person, items, closure, topStyle, socksStyle: 1, fittedSlots: [1, 2] });
      assert.equal(res.status, 200);
      const { body } = fetch.mock.calls.at(-1).arguments[1];
      assert.equal(body.get("size"), "1024x1536");
      const prompt = body.get("prompt");
      assert.match(prompt, /inner top and its hem underneath the jacket/);
      assert.match(prompt, /scrunched down at the ankles/);
      assert.match(
        prompt,
        topStyle === 1 ? /fully untucked.*upper hip.*visible hem/ : /fully tucked into.*waistband/,
      );
      assert.doesNotMatch(prompt, topStyle === 1 ? /fully tucked/ : /untucked/);
      assert.doesNotMatch(prompt, /diptych|panel|y=530|y=670/);
    }
  }
  assert.equal((await call({ ...outfit, topStyle: 1 })).status, 200);
  const standalone = fetch.mock.calls.at(-1).arguments[1].body.get("prompt");
  assert.match(standalone, /fully untucked/);
  assert.doesNotMatch(standalone, /jacket/);
});

test("One sock fit preserves the loafers and puts each style on both legs of the correct panel", async (t) => {
  const fetch = upstream(t);
  const template = uri("jpeg", "two-knee-to-toe-crops");
  const res = await call({ ...fit, slot: 4, person: template });
  assert.equal(res.status, 200);
  assert.equal(fetch.mock.callCount(), 1);
  const { body } = fetch.mock.calls[0].arguments[1];
  assert.equal(await body.getAll("image[]")[0].text(), "two-knee-to-toe-crops");
  assert.equal(body.get("size"), "1536x1024");
  const prompt = body.get("prompt");
  assert.match(prompt, /horizontal diptych.*two equal 768x1024 panels side by side/);
  assert.match(prompt, /knees through toes.*toe positions/);
  assert.match(prompt, /both feet in each panel.*original black penny loafers/);
  assert.match(prompt, /Left panel only, both socks upright[^.]*full natural height/);
  assert.match(
    prompt,
    /Right panel only, both socks scrunched[^.]*ankles[^.]*visibly shorter[^.]*fabric folds/,
  );
  assert.match(prompt, /ribbing.*knit pattern.*cuff design/);
  assert.match(prompt, /No added text.*gutters/);
  assert.doesNotMatch(prompt, /full-length|entire head|quadrant/);
});

test("Outfit sock styles default upright, coexist with jacket settings and require socks", async (t) => {
  const fetch = upstream(t);
  const items = [null, garment, garment, garment, garment, shoes];
  for (const socksStyle of [undefined, 0, 1]) {
    const res = await call({ person, items, closure: 3, socksStyle, fittedSlots: [4] });
    assert.equal(res.status, 200);
    const { body } = fetch.mock.calls.at(-1).arguments[1];
    assert.equal(body.get("size"), "1024x1536");
    const prompt = body.get("prompt");
    assert.match(prompt, /fully closed/);
    assert.match(prompt, /Image 5 supplies only the socks\. This piece is fitted/);
    assert.match(
      prompt,
      socksStyle === 1 ? /scrunched down at the ankles/ : /upright.*full natural height/,
    );
    assert.doesNotMatch(prompt, socksStyle === 1 ? /upright/ : /scrunched/);
    assert.doesNotMatch(prompt, /diptych|panel|penny loafers/);
  }
  assert.equal((await call({ ...outfit, socksStyle: 1 })).status, 200);
  assert.doesNotMatch(fetch.mock.calls.at(-1).arguments[1].body.get("prompt"), /socks|scrunched/);
});

test("One jacket fit preserves the four torso crops and orders all closures across the square", async (t) => {
  const fetch = upstream(t);
  const grid = uri("jpeg", "four-torso-template");
  const res = await call({ ...fit, slot: 2, person: grid });
  assert.equal(res.status, 200);
  assert.equal(fetch.mock.callCount(), 1);
  const { body } = fetch.mock.calls[0].arguments[1];
  assert.equal(await body.getAll("image[]")[0].text(), "four-torso-template");
  assert.equal(body.get("size"), "1536x1536");
  const prompt = body.get("prompt");
  assert.match(prompt, /2x2 grid.*768x768 torso crops/);
  assert.match(prompt, /same head crop.*hand locations/);
  assert.match(prompt, /Upper left jacket fully open/);
  assert.match(prompt, /Upper right jacket fastened only along the bottom third[^.]*deep V/);
  assert.match(prompt, /Lower left jacket fastened along the bottom half[^.]*just below the bust/);
  assert.match(prompt, /Lower right jacket fully closed/);
  assert.match(prompt, /original zipper or buttons/);
  assert.match(prompt, /white tee visible through every opening.*plain black skirt/);
  assert.match(prompt, /No added labels, marks, captions, gutters, dividers/);
  assert.doesNotMatch(prompt, /full-length|entire head|both feet/);
});

test("Outfits request one portrait with the selected closure and default the jacket to open", async (t) => {
  const fetch = upstream(t);
  const items = [null, garment, garment, garment, null, shoes];
  const states = [/fully open/, /bottom third/, /bottom half/, /fully closed/];
  for (const closure of [undefined, 0, 1, 2, 3]) {
    const res = await call({ person, items, closure, fittedSlots: [2] });
    assert.equal(res.status, 200);
    const { body } = fetch.mock.calls.at(-1).arguments[1];
    assert.equal(body.get("size"), "1024x1536");
    const prompt = body.get("prompt");
    assert.match(prompt, /Image 3 supplies only the outer jacket\. This piece is fitted/);
    assert.match(prompt, /original zipper or buttons/);
    assert.match(prompt, states[closure ?? 0]);
    assert.equal(states.filter((state) => state.test(prompt)).length, 1);
    assert.doesNotMatch(prompt, /quadrant|contact sheet/);
  }
  assert.equal((await call({ ...outfit, closure: 3 })).status, 200);
  assert.doesNotMatch(fetch.mock.calls.at(-1).arguments[1].body.get("prompt"), /jacket|fasteners/);
});

test("Outfit references match actual image order when optional slots are empty", async (t) => {
  const fetch = upstream(t);
  const res = await call({ ...outfit, fittedSlots: [5, 1] });
  assert.equal(res.status, 200);
  const { body } = fetch.mock.calls[0].arguments[1];
  const files = body.getAll("image[]");
  assert.equal(files.length, 4);
  assert.equal(files[3].type, "image/webp");
  assert.equal(await files[3].text(), "sample-shoes");
  const prompt = body.get("prompt");
  assert.match(prompt, /Image 2 supplies only the inner top\. This piece is fitted/);
  assert.match(
    prompt,
    /Image 3 supplies only the bottom\. Image 4 supplies only the shoes\. This piece is fitted/,
  );
  assert.match(prompt, /Ignore that person's face, body, other garments and background/);
  assert.equal((await call(outfit)).status, 200);
  assert.doesNotMatch(fetch.mock.calls[1].arguments[1].body.get("prompt"), /mannequin/);
});

test("Invalid modes, slot combinations and malformed images never leave the Worker", async (t) => {
  const fetch = upstream(t);
  const bad = [
    "{",
    null,
    [],
    false,
    {},
    { ...fit, mode: "typo" },
    { ...fit, items: outfit.items },
    { ...fit, fittedSlots: [] },
    { ...fit, slot: 2, closure: 1 },
    { ...fit, slot: 4, socksStyle: 0 },
    { ...fit, slot: 7, bagStyle: 0 },
    { ...fit, slot: 7, bagStyle: 1 },
    { ...fit, topStyle: 0 },
    { ...fit, topPair: true, topStyle: 1 },
    ...[null, "true", false, 0, 1, [], {}].map((topPair) => ({ ...fit, topPair })),
    ...[0, 2, 3, 4, 5, 6, 7].map((slot) => ({ ...fit, slot, topPair: true })),
    { ...fit, person: garment },
    { ...fit, garment: undefined },
    { ...fit, person: null },
    ...[-1, 8, 1.5, null, true, "1", undefined].map((slot) => ({ ...fit, slot })),
    ...[
      null,
      1,
      {},
      "https://example.test/photo.jpg",
      "data:image/jpeg;base64,",
      "data:image/png;base64,Zm=8",
      "data:image/jpeg;base64,YQ===",
      "data:image/jpeg;base64,abc",
      "data:image/png;base64,%%%%",
      uri("svg+xml", "<svg/>"),
    ].map((garment) => ({ ...fit, garment })),
    { ...outfit, person: "" },
    { ...outfit, slot: 2 },
    { ...outfit, garment },
    { ...outfit, topPair: true },
    { ...outfit, topPair: false },
    ...[null, "0", "1", false, true, {}, [], -1, 0.5, 2].map((bagStyle) => ({
      person,
      items: [...outfit.items, null, garment],
      bagStyle,
    })),
    ...[null, "0", "1", false, true, {}, [], -1, 0.5, 2].map((topStyle) => ({ ...outfit, topStyle })),
    ...[null, "1", false, {}, [], -1, 1.5, 4].map((closure) => ({ ...outfit, closure })),
    ...[null, "0", "1", false, true, {}, [], -1, 0.5, 2].map((socksStyle) => ({
      ...outfit,
      socksStyle,
    })),
    { ...outfit, items: outfit.items.slice(1) },
    { ...outfit, items: [...outfit.items, garment] },
    { ...outfit, items: [...outfit.items, garment, garment, null] },
    { ...outfit, items: [...outfit.items, null, false] },
    { ...outfit, items: [...outfit.items, "bad", null] },
    { ...outfit, items: [...outfit.items, null, garment], fittedSlots: [6] },
    { ...outfit, items: [...outfit.items, garment, null], fittedSlots: [7] },
    { ...outfit, items: [...outfit.items, garment, garment], fittedSlots: [8] },
    { ...outfit, fittedSlots: [7] },
    ...[1, 3, 5].map((missing) => ({
      ...outfit,
      items: outfit.items.map((p, i) => (i === missing ? null : p)),
    })),
    ...[null, 2, {}, [2], ["1"], [5, 5], [3.3], [-1], [6], [false]].map((fittedSlots) => ({
      ...outfit,
      fittedSlots,
    })),
  ];
  for (const invalid of bad) {
    assert.equal((await call(invalid)).status, 400, JSON.stringify(invalid));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("Consent, content type and byte count are checked before contacting the provider", async (t) => {
  const fetch = upstream(t);
  for (const headers of [
    { "X-Muse-Try-On": "" },
    { "X-Muse-Try-On": "true" },
    { "Content-Type": "text/plain" },
    { "Content-Length": "1" },
    { "Content-Length": "-1" },
    { "Content-Length": "NaN" },
  ])
    assert.equal((await call(fit, headers)).status, 400);
  assert.equal((await call(fit, { "Content-Length": "14000001" })).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Network failures, redirects and unusable provider replies reveal no provider details", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw Error("provider detail");
  });
  const check = async (status) => {
    const res = await call(fit);
    assert.equal(res.status, status);
    assert.equal(await res.text(), "");
  };
  await check(502);
  for (const [status, mapped] of [
    [401, 422],
    [403, 422],
    [429, 429],
    [307, 502],
    [500, 502],
  ]) {
    fetch.mock.mockImplementationOnce(async () => new Response("provider detail", { status }));
    await check(mapped);
  }
  for (const text of ["not JSON", "{}", '{"data":[]}', '{"data":[{"b64_json":"bad!"}]}']) {
    fetch.mock.mockImplementationOnce(async () => new Response(text));
    await check(502);
  }
});
