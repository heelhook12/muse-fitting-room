![Muse on a phone, showing the fitting room and two outfits side by side in Together.](docs/preview/muse.jpg)

# Muse

I built Muse so we could plan what to wear together without piling half our closet on the bed.

Swipe across the model to change one piece at a time. Keep the suede bomber, swap the white tee for a striped one, then see how it looks with the jacket half buttoned. Tap the two-person icon to dress both models side by side.

[Fitting room](docs/preview/fitting-room.png) · [Together](docs/preview/together.png) · [Closet](docs/preview/closet.png)

## Try it locally

You’ll need Node.js 22.13 or newer and npm. Run these commands from the project folder.

```sh
npm ci
npm run dev
```

On the same computer, open the local address Vite prints in the terminal. Both sample wardrobes work without an account or API keys. If you’re using a mouse, click the arrows beside each layer.

In **Together**, tap **Muse** or **Studio** to choose whose outfit to edit. The other outfit stays put. Choose **Save look** to name a favorite. To pick up where you left off, open **Lookbook**, select the outfit and tap **Wear this look**.

The demo saves looks in your browser. Clearing site data removes them.

## How the clothes fit together

Try moving the cognac bag from **In hand** to **Over shoulder**. Watch where the handle disappears behind the fingers and where the strap meets the sleeve. The [handbag renderer](src/handbags.ts) uses the same [bag image](public/images/extra-7-0.webp) for both.

Muse uses React and TypeScript for the controls and [Canvas](src/studio.ts) to draw each outfit. The [suede bomber](public/images/jacket-0.webp) has four versions, from open to fully buttoned. The shirt underneath is a separate layer. When you swap tees, the browser redraws the outfit on the spot.

## Working on Muse

- `npm run preview` builds and serves the local demo.
- `npm run check` runs the tests, checks types and builds the production app.

The production build expects a [private server](docs/architecture.md) for sign-in and shared wardrobes. Fitting uploaded garments and rendering realistic try-ons use OpenAI. Outfit suggestions use Anthropic with an optional OpenAI fallback. These services can incur charges.

[Contributing](CONTRIBUTING.md) · [Privacy and security](SECURITY.md) · [Sample images](docs/images.md)

## License

Muse is available under the [MIT License](LICENSE). The bundled fonts, [Bodoni Moda](public/fonts/LICENSE-bodoni.txt) and [DM Sans](public/fonts/LICENSE-dm.txt), retain their SIL Open Font Licenses.
