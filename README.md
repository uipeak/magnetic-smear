# Magnetic Smear

A hover effect that makes a card behave like a soft object in an invisible magnetic field. The card bulges toward the pointer, smears outward in streaks, leans with motion, and settles back with inertia when the pointer leaves. It is not a 3D tilt.

Part of [UI Peak](https://uipeak.io).

## Run the demo

The demo is the Highland Escape card with an Attract / Repel switch.

Open it through a local web server (the effect loads files, so opening `index.html` straight from disk will not work):

```bash
npx serve .
# or
python3 -m http.server
```

Then open the address it prints and move your mouse over and around the card.

## Use it on your own card

1. Copy `magnetic-smear.js` into your project.
2. Make sure the card's parent is positioned, and add one CSS rule:

```html
<div style="position: relative">
  <div class="card" id="card">…your card, unchanged…</div>
</div>

<style>
  canvas.fx { position: absolute; pointer-events: none; visibility: hidden; }
</style>

<script type="module">
  import { magneticSmear } from "./magnetic-smear.js";

  const fx = magneticSmear(document.getElementById("card"), {
    // list every web font the card uses, so the moving copy matches
    fonts: [{ family: "Inter", src: "assets/inter-latin-variable.woff2", weight: "100 900" }],
  });
</script>
```

Your card looks exactly the same at rest. The effect only takes over while the pointer is near.

## Options

| Option | Default | What it does |
|---|---|---|
| `bulge` | `0.2` | How much the card swells toward the pointer. `0.3` and up is strong. |
| `smear` | `0.13` | Length of the streaks. Keep at or below about `0.15` on cards with text. |
| `fringe` | `0.05` | Red/blue colour separation in the streaks. |
| `jitter` | `0` | `0` gives visible stepped streaks, `1` gives smooth ones. |
| `radius` | `110` | Size of the sharp zone around the pointer, in px. |
| `reach` | `140` | How far outside the card the pull is felt, in px. |
| `polarity` | `1` | `1` attracts (bulge), `-1` repels (pinch). Can be changed live. |
| `response`, `ratio` | `0.34`, `0.72` | Speed (seconds) and bounce while the pointer is near. `ratio: 1` means no bounce. |
| `release`, `releaseRatio` | `0.52`, `0.8` | Speed and bounce of the return. |
| `pad` | `72` | Room around the card for the smear to spill into, in px. |
| `bleed` | `40` | Room around the card kept in the copy, for shadows. Must be smaller than `pad`. |
| `fonts` | `[]` | Web fonts the card uses: `{ family, src, weight, style }`. |

Options can be changed at any time through `fx.options`, for example `fx.options.polarity = -1`.

## Methods

| Method | What it does |
|---|---|
| `fx.capture()` | Retakes the copy of the card. Call it after the card's content or size changes. |
| `fx.watch(ms)` | Keeps the effect checking for `ms` milliseconds. Call it when the card starts moving on its own (a slide, a carousel). |
| `fx.settle()` | Lets go of the card and resolves when the real card is back on screen. |
| `fx.target(el)` | Moves the effect to another element with the same parent. |
| `fx.stop()` | Removes the effect. |

## How it works

A shader can only bend a picture, so the effect takes a picture of the card (its HTML, drawn into an SVG image) and bends that with WebGL. The real card stays in the page, invisible, only while the copy is moving. Layout, links, clicks, focus and screen readers keep working on the real card.

Strength depends on the distance between the pointer and the card, not on a hover on/off. The motion comes from damped springs, so there is no separate "return" animation.

## Good to know

- **Images and fonts** inside the card are embedded into the copy automatically. Images must come from the same site (or allow cross-origin loading). Fonts must be listed in `fonts`.
- **The copy is a snapshot.** Videos, inputs or hover states inside the card do not update while the effect is running. Call `fx.capture()` after changes.
- **Reduced motion.** The effect switches itself off for people who have asked their system to reduce motion.
- **Mouse only.** There is no hover on touch screens, so the effect does not run there.
- **One WebGL canvas per card.** Fine for a few cards. Browsers limit how many can exist at once (about 16).

## Tested

Tested in Chromium only, using software rendering. Not yet tested in Safari or Firefox, or for frame rate on a real graphics card.

## Credits

- Inter typeface by The Inter Project Authors, SIL Open Font License 1.1 (see `assets/Inter-LICENSE.txt`).
