# How Muse works

[Back to the fitting room](../README.md)

## Instant preview

Each model has an independent outfit. An outfit records the selected piece in each of eight slots, plus the styling choices for tops, jackets, socks and bags. The app swaps the active outfit when you switch models. In Together mode it draws both outfits.

The portraits and clothing samples share a reference pose. Canvas draws the layers in order and uses masks to keep hands, collars and overlapping hems visible. A jacket sheet contains four fastening options. The handbag renderer finds the visible handle and follows the sleeve edge to position the strap. Changing these controls reuses the same images.

| Area | Start here |
| --- | --- |
| Outfits, model selection and undo | [catalog.ts](../src/catalog.ts) and [main.tsx](../src/main.tsx) |
| Two independent canvases | [Together.tsx](../src/Together.tsx) |
| Drawing order and masks | [studio.ts](../src/studio.ts), [mens.ts](../src/mens.ts) and [handbags.ts](../src/handbags.ts) |
| Preparing a fitted garment | [fitting.ts](../src/fitting.ts) and [layers.ts](../src/layers.ts) |
| Browser storage | [vault.ts](../src/vault.ts) |
| Authenticated routes and shared storage | [worker.mjs](../server/worker.mjs), [closet.mjs](../server/closet.mjs) and [models.mjs](../server/models.mjs) |

## Local demo

Development and preview builds accept the sample profile only on localhost or the IPv4 loopback address. Sample looks are stored in IndexedDB without an account key. The clothing and model images come from the bundled assets. The demo has no credential entry or remote wardrobe sync.

The production build expects a signed session from the Worker. Keep the demo build separate from production. The private app depends on server routes and cannot be deployed as a static GitHub Pages site.

## Optional private service

The [configuration template](../wrangler.example.jsonc) describes a separate Cloudflare Worker deployment. It is deliberately incomplete. A deployment needs its own hostname, rate-limit bindings, server secret, private S3 bucket and federated storage role. Supply these in the target environment. The Worker handles requests before any static asset. Browser requests and the Worker share an origin.

The two fixed sign-ins can view the shared catalog and approved portraits. Wardrobe labels control which clothes appear when styling each model. They do not isolate one account’s data from the other. Each sign-in has its own encrypted browser lookbook. The app reads approved portraits and has no portrait editing endpoint.

| Action | Information used |
| --- | --- |
| Change an outfit | The browser loads the selected assets and redraws the canvas. No AI request is needed. |
| Fit a new garment | After confirmation, the Worker sends the prepared clothing image and a sample reference to OpenAI. The browser extracts a reusable layer. Saving shares the layer and thumbnail. |
| Request a realistic try-on | After confirmation, OpenAI receives the selected model and garment references. Saving a look keeps a snapshot in the current browser. |
| Suggest an outfit | The stylist sends garment names and the style request to Anthropic. An optional text fallback can send the same inputs to OpenAI. |

The tests use temporary fixtures and simulated provider responses. See [privacy and deployment notes](../SECURITY.md) before working with any real data.
