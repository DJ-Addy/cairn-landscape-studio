---
inclusion: auto
name: look
description: Visual direction for Cairn's interface and renders (the late-1990s landscape-studio look). Use when styling UI components, choosing colours, icons or swatches, designing the sky dome or material spheres, or tuning how skies, haze, water and terrain look in the shader.
---

# Look and feel: the late-1990s landscape studio

The user's standing direction: **keep the classic 1990s landscape-software look.** Cairn
should feel like opening a beloved desktop landscape studio from that era, in a browser. The
PRD's Design criterion asks for "a tactile interface in the spirit of the original".

Evoke the feel. Never copy: no icons, textures, presets, sample scenes, layouts or screenshots
from the original, and its name never appears in the product (see the guardrails in
`product.md`). Every pixel of chrome is drawn by us in CSS or SVG.

## Interface

- **A dark studio, not a web page.** One full-window workspace with graphite and gunmetal
  panels, no white backgrounds, no card grids. The preview viewport is the hero and takes most
  of the window.
- **Bevelled, tactile chrome.** Panels and buttons have a light top-left edge and a dark
  bottom-right edge; controls sit in recessed wells. A faint noise or brushed texture made in
  CSS gives the metal some grain. Pressed buttons sink (inset shadow, 1 px shift), and active
  tools stay lit.
- **Objects, not form fields.** Materials are picked from glossy spheres; sky presets from small
  sky-dome tiles; the sun is a glowing disc dragged across a hemispherical dome seen from above,
  drawn heading-up from the camera, with compass ticks and N, E, S, W running clockwise like a
  real compass (the readout gives the compass point and bearing, "S 190° · el 12°"). Sliders have chunky thumbs and engraved tracks. Toggles look like
  physical switches with an indicator light.
- **Labels like engraved type.** Small, letter-spaced, upper-case or small-caps labels; numeric
  readouts in tabular figures. Two bundled fonts only, Saira (text) and Michroma (wordmark and engraved labels), both SIL OFL 1.1, installed from npm (`@fontsource/*`) and served from the app's own origin, so there is still no network request to anyone else.
- **One warm accent.** Neutral chrome with one warm accent (amber or sunset orange) for the
  active tool, the Render button and progress; sky-preset colours appear only in their swatches.
- **The Render button is an event.** Large and unmistakable. While rendering, a progress strip
  names the pass (coarse, medium, full, refine) and counts samples; Cancel is always visible.
- **A viewfinder, not a surprise.** The preview marks the 1280 x 720 frame with amber corner
  marks, a "1280 × 720" tag and a dim outside it; the render then resolves in exactly that
  rectangle, so pressing Render never changes the framing.
- **Snappy motion.** Presses and toggles respond immediately (under 100 ms); no long easing on
  controls. Respect `prefers-reduced-motion`.
- **Icons** are simple, geometric and drawn for Cairn in SVG: raise, lower, smooth, orbit,
  render, download, link, undo, redo.

## Renders

- **Skies with drama.** Strong zenith-to-horizon gradients, a visible sun disc with a glow,
  rich saturated presets: a clear blue day, a warm dusk, a heavy slate storm, a crimson
  blood moon.
- **Aerial perspective.** Haze fades distant terrain into the horizon colour; it is the main
  depth cue and should be strong enough to read in a thumbnail.
- **Mirror water.** A calm water plane with Fresnel reflections of the terrain and sky; the
  shoreline should read clearly.
- **Crisp terrain.** Clean ray-marched silhouettes, cast shadows with soft edges, stratified
  cliffs, snow on high flat ground. Materials blend by height and slope so a peak reads
  shore → meadow → rock → snow at a glance.
- **The pass-by-pass reveal is the signature moment.** 16 px blocks, then 4 px, then full
  resolution, then the image sharpens as samples accumulate. Keep the blocks visible long
  enough to see; never hide them behind a spinner.

## The default scene

The first frame a judge sees sells the product: sunlit peaks above a calm lake, warm low sun,
light haze, the classic look in one glance. Any change to `DEFAULT_SCENE`, the sky presets or
the materials should be checked with a smoke-test screenshot of the app before it lands.
