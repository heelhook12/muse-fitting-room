![Muse — a fitting room for two. The mobile fitting room and Together view with sample outfits.](docs/preview/muse.jpg)

# Muse

Build an outfit, compare it with a second look, and save the combinations you like. Muse is a mobile-first wardrobe app built with React, TypeScript and the Canvas API. Swapping a jacket or changing the way a bag is worn happens in the browser.

**[Fitting room](docs/preview/fitting-room.png) · [Together](docs/preview/together.png) · [Closet](docs/preview/closet.png) · [How it works](docs/architecture.md)**

## Try it locally

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the loopback URL Vite prints in the terminal. The demo includes **two fictional models and eight clothing categories**. No accounts, API keys, cloud storage or personal photos are needed.

1. **Build a look.** Swipe across the model or use the arrows beside each clothing layer. Pick **Outerwear** to try the jacket open, partially fastened or closed.
2. **Compare outfits.** Tap the two-person icon to open **Together**. Tap **Studio** to edit the second outfit while **Muse** keeps the first one.
3. **Save a favorite.** Choose **Save look**, give it a name and reopen it from **Lookbook**. Choose **Wear this look** to keep editing.

Local looks stay in the current browser. Clearing site data removes them.

## What runs where

| Feature | Local demo | Private server |
| --- | :---: | :---: |
| Browse, filter and style the two sample wardrobes | Yes | Yes |
| Adjust hems, buttons, socks and handbag position | Yes | Yes |
| Dress both models side by side | Yes | Yes |
| Save and restore looks on the device | Yes | Yes |
| Share fitted clothing between two sign-ins | — | Optional |
| Fit an uploaded garment or render a full-photo try-on | — | Optional |
| Ask for outfit suggestions | — | Optional |

The instant preview combines reusable clothing layers. It shows how pieces work together and can only approximate physical fit. The optional server integrates with private object storage and external AI providers. A confirmed AI request may incur charges.

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local sample wardrobe with hot reload |
| `npm run preview` | Build and serve the demo on loopback |
| `npm test` | Test wardrobe behavior and server routes with simulated services |
| `npm run build` | Type-check and bundle the frontend for the authenticated Worker |
| `npm run check` | Run the tests and production build |

See the [architecture and data flow](docs/architecture.md), [sample photography](docs/images.md), [contribution guide](CONTRIBUTING.md) and [privacy guidance](SECURITY.md).

## Assets

The models and clothing shown here are generated samples. The bundled fonts are Bodoni Moda and DM Sans. Their [Bodoni Moda license](public/fonts/LICENSE-bodoni.txt) and [DM Sans license](public/fonts/LICENSE-dm.txt) are included.
