# Sample photography

All sample pictures were made with built-in ImageGen. The wardrobe contains no personal photos. The app uses optimized WebP copies in [public/images](../public/images). The base is 0.webp, the three edits are 1–3.webp and the no-jacket edit is 4.webp. Wardrobe and footwear each use one sheet.

- [Three outfit edit prompts](variant-prompts.txt)
- [Product contact sheet prompts](catalog-prompts.json)

## Original model prompt

Use case: photorealistic fashion e-commerce. Asset type: the main model for an editorial virtual dressing room.
Generate one vertical studio photo, 2:3. A beautiful adult 27 year old Vietnamese fashion model with warm beige skin and rich dark espresso hair in a sleek low bun behind her head, wispy face framing strands, delicate tiny gold hoops, natural makeup, fine features, slight relaxed friendly smile. FULL BODY from her cap to her shoes. Very stylish off-duty Paris / Seoul street chic. Wearing a plain chocolate brown washed cotton baseball cap, a rich chestnut brown oversized cropped suede bomber jacket with collar over a fitted white crew neck T-shirt tucked into high waisted charcoal black short tailored A-line mini skirt, white rib crew socks and shiny black penny loafers. Jacket has very visible soft luxe suede texture, beautifully draped folds, worn open to clearly reveal the white shirt, jacket hem hits waistband at hip. No bag, no sunglasses. Front facing naturally poised, both arms relaxed straight alongside body, hands visible alongside skirt, legs straight gently separated in a symmetrical balanced stance hip-width apart, toes slightly outward, looking at the camera.
Seamless uniform very light warm ivory studio background and floor (#f6f3ed), gentle diffused daylight editorial studio lighting, tiny soft realistic ground shadow only directly beneath feet. Luxury lookbook photography shot at waist height on 85mm lens. High detail, real skin, correct human anatomy, natural proportions. Put model perfectly centered horizontally filling 94% of image height with tiny breathing room above baseball cap and below soles. No text, no logos, no props, no border, no collage.

## Base layer edit prompt

Identity-preserve photo edit for a layered fashion fitting room. Edit the source photo in place, 1024 × 1536 portrait. Remove only the baseball cap, the brown jacket, and the white socks. Reveal her own dark center-parted hair smoothly pulled back in a low bun and the same fitted plain white short-sleeved crewneck T-shirt tucked into exactly the original high-waisted black mini skirt. Her arms hang naturally down under where the jacket sleeves were, hands in exactly their current positions alongside the skirt. Bare ankles in exactly her current glossy black penny loafers. Preserve all unaffected pixel positions especially her face, eyes, mouth, earrings, hands, skirt and hem, legs, knees, shoes, and studio backdrop. Keep the exact same young adult woman’s identity, smile, proportions and stance, full-length head-to-toe framing, cream backdrop, natural shadows, and lighting. No reframing, zoom, labels or collage.

## Additional model and style assets

The fictional Studio model in `studio.webp` uses the neutral sample as a framing and lighting reference. Each `jacket-*.webp` contains four crops from the matching sample jacket, aligned to the upper body of the Muse pose. `socks-fits.webp` provides two sock shapes. The app selects a cell when the wearer changes a style. These public build assets contain only generated samples.

### Studio

Use the neutral AI model as a lighting and framing reference. Create a fictional 30-year-old man with short dark hair, a relaxed expression and natural athletic proportions. Use a tucked white crew-neck tee, dark straight-leg trousers and black loafers. Show him standing straight, arms by his sides, facing the camera, in a 1024 by 1536 full-length studio portrait against warm ivory. Keep both shoes, hair and soft shadow in frame.

### Sample jackets

Use a square contact sheet of four identical torso crops from the sample model. Keep position, background, collar, sleeves and hardware consistent. Leave the upper left jacket open. Fasten the lower third of the upper right jacket, the lower half of the lower left jacket and the entire lower right jacket. Show a wider area of the white tee in the upper right panel than the lower left panel. Preserve fabric texture and realistic folds. Use the original zipper or buttons. No dividers, margins or text.

### Sample socks

Use the lower-leg crop of sample 0. Place two identical copies side by side. Edit the left pair of ribbed ivory crew socks to be fully upright, smooth, just below the widest calf. Scrunch the right pair down in three to four thick folds above the ankles. Keep the lower legs, black penny loafers, shadows, light and crop aligned. No text or borders.

### Loose tee and accessories

Use the neutral fictional Muse sample as the pose reference. Keep the camera, light, body, skirt, hands and shoes aligned. Show the white tee hanging naturally over the waistband to the upper hip.

The accessory samples are a generated transparent product sheet. Its four cells contain tortoise sunglasses, gold wire frames, a cognac top-handle bag and a burgundy crescent bag. Each is packaged as a separate WebP. Personal photos and private wardrobe files stay out of the repository.

### Studio instant wardrobe

The fictional Studio sample supplies the body, pose and lighting for three full-length looks. The jeans plate adds denim, a knit beanie and suede boots. The stone plate supplies tailored shorts, a bucket hat and bare ankles. The casual plate supplies the untucked tee, navy cap, ribbed socks and low-top sneakers. Two square jacket sheets store four fastening options each. A separate 4 × 4 product sheet and a 2 × 2 hat sheet supply the thumbnails and clothing references. These assets were generated for the build using only fictional references.

The browser combines these layers and applies color variants locally. An optional approved portrait is loaded from the authenticated model route. A temporary canvas aligns its head to the sample neckline. The app never uploads this composite when cycling pieces. The local demo saves sample looks in browser storage. Signed-in profiles use encrypted browser storage for outfit snapshots.
