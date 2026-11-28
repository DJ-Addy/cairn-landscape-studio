---
inclusion: always
---

# Product: Cairn

Cairn is a browser landscape studio and a Kiroween 2026 entry in the Resurrection category.
It brings back the late-1990s desktop landscape workflow: shape a terrain, set a sky, pick a
material, and watch a ray-traced render resolve pass by pass. It is an original homage with its
own name, code and artwork. Due Dec 4, 2026, 2:00 PM Pacific; we aim to submit on Dec 3.

The bet is one polished loop over a broad feature list. When a choice trades breadth for
finish, choose finish.

## Audience

- People who miss the classic 1990s landscape programs and cannot run them comfortably today.
- Hobbyists who want a landscape image (a wallpaper, album art, a tabletop backdrop) without
  learning a full 3D suite.
- Judges are the first users. The rules let them judge from the video alone, so the core flow
  below is also the demo script.

## Core flow (this is also the demo)

1. Open the URL. A default scene loads already lit, with a live preview.
2. Pick a terrain preset or randomize, then sculpt with a raise and lower brush.
3. Drag the sun across a sky dome control and choose a sky preset: dusk, storm or blood moon.
4. Choose a terrain material, switch water on and set its level.
5. Press Render. The image resolves from coarse blocks to a clean frame, pass by pass.
6. Download the PNG, or copy a link that reopens the exact scene.

## The 60-second judge path

A judge must get from a blank visit to a downloaded PNG in under 60 seconds, with no install
and no login. Protect this path above everything else:

- The first paint is a finished-looking scene, never an empty canvas or a spinner wall.
- Render is one obvious click (or `R`) from the first screen; Download is one click after it.
- Nothing on the path asks a question, opens a modal, or needs reading a help page.
- A 1280 x 720 render finishes in under 20 s on an integrated GPU, so the path fits in 60 s
  with time to spare for one preset change and one sky change.

## Scope

Seven must-haves make the core loop. Nothing else starts until they have no open bugs.

| Feature | Priority | Done when |
| --- | --- | --- |
| Terrain generator | Must | A 256 x 256 heightmap from fractal noise, with 5 presets and a randomize button; the same seed always gives the same terrain |
| Sculpt brush | Must | Raise, lower and smooth with adjustable size; edits show in the preview within one frame |
| Sky and light | Must | Sun moved on a dome control, a haze slider, and 3 sky presets (dusk, storm, blood moon) |
| Materials and water | Must | 5 terrain materials blended by height and slope; a water plane with adjustable level and reflections |
| Live preview | Must | Orbit and zoom at 30 fps or better on an integrated GPU |
| Progressive render | Must | A 1280 x 720 frame with shadows, haze and reflections resolves coarse to fine in under 20 seconds, and can be cancelled |
| Export and share | Must | PNG download, plus a link that reopens the same scene |
| Sample gallery | Stretch | 6 ready scenes on the start screen, one click to open |
| Cloud layer | Stretch | One procedural cloud deck with coverage and height controls |
| Primitive objects | Stretch | Spheres and stacked stones placed on the terrain and included in the render |

Cut for this build: object import, booleans, animation, a node-based material editor, saved
accounts.

Feature freeze is Dec 1, end of day: no new features after it, whatever state the stretch list
is in. Cut lines: if the final render is not working by Nov 29, ship the preview shader at a
higher step count with the coarse-to-fine reveal; if the brush is unstable by Nov 30, ship
presets and randomize only.

## Non-goals

- Feature parity with the original program, or opening its scene files.
- Boolean modeling, object import, animation and a deep materials editor.
- Accounts, cloud storage or any backend.
- Editing on a phone. Opening a shared scene on a phone must still work.

## Interface rules

- No placeholder panels and no dead buttons. Every visible control changes the scene, the view
  or the output. If a control is not ready, it is not shown.
- Every change is visible in the preview within one frame, and every edit is one undo step
  (a whole slider drag, sun drag or brush stroke coalesces into one step).
- Errors are human: without WebGL2 the page explains what is missing and what to try, instead
  of a blank canvas or a stack trace.
- Plain words in the interface: Terrain, Sculpt, Sky, Sun, Haze, Material, Water, Render,
  Download PNG, Copy link.

## Look and feel

The user's direction is to keep the classic late-1990s landscape-software look: a tactile,
dark studio with bevelled panels, glossy sphere swatches, a sky dome for the sun, and dramatic,
saturated renders. Evoke that feel; draw every pixel of it ourselves. The detailed direction
lives in `look.md` (loaded automatically when working on styling or the render look).

## Originality guardrails (verbatim from the PRD)

> Originality guardrails. Bryce is still proprietary Daz 3D software, and the rules require
> original work that infringes no third-party rights and a video free of third-party
> trademarks. This is practical guidance, not legal advice.
>
> - No "Bryce" in the product name, logo or interface.
> - No copied icons, textures, presets, sample scenes or screenshots from the original.
> - Credit the inspiration in the text description and README only, in plain words.
> - In the video, say what inspired it without showing the original's interface or logo.

In practice: that name never appears in any string a user can see, in the logo, in page
titles, meta tags, file names offered for download, or console output. The only place it is
written in the repo outside planning docs is the README credits line. Do not copy the
original's control layout either; arrange our own.
