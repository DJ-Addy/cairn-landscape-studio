# Devpost project description

Paste each section below into the matching Devpost field. "Built with" goes in the tags box
and "Try it out" in the links section. Replace `[VIDEO URL]` once the video is on YouTube.

---

## Inspiration

Landscape programs of the late 1990s had a simple loop: raise a mountain, set a sky, pick a
rock or desert material, press render, and watch the image resolve pass by pass. Those
programs are hard to run comfortably on a modern machine. I wanted that loop back in a
browser, with nothing to install and no account to make.

The inspiration is Bryce, a 1990s landscape program that is now proprietary Daz 3D software.
Cairn shares no code, artwork or assets with it.

---

## What it does

Open the link. A mountain scene loads already lit, with a live 3D preview. The whole loop
takes under a minute:

1. Pick a terrain preset (Peaks, Mesa, Dunes, Archipelago, Canyon) or press Randomize, then
   sculpt with the Raise, Lower and Smooth brushes.
2. Pick a sky preset (Clear, Dusk, Storm, Blood Moon) and drag the sun across the sky dome.
3. Pick one of five terrain materials from the sphere swatches and set the water level.
4. Press Render (or `R`). The 1280 × 720 frame resolves from coarse blocks to full
   resolution, then sharpens to 32 samples a pixel, in about 4 seconds on an integrated GPU.
5. Download the PNG, or Copy link: the link reopens the same scene in any browser, and on a
   phone it opens in a viewer.

Beyond the core loop:

- **Sample gallery:** six ready-made scenes, each thumbnail a small render of the scene.
- **Atmosphere:** a cloud deck (coverage and height) and ground fog (density and height).
- **Objects:** spheres, cubes, cylinders, cones, rings and stacked-stone cairns, in six
  finishes including chrome and glass, placed on the land and dragged around.
- **Terrain shaping:** Roughness, Erosion and Terraces (with Flatten), applied before the
  brush strokes so the same settings always give the same terrain.

The renderer is a WebGL2 ray marcher. One fragment shader traces every pixel, marches toward
the sun for shadows, reflects the sky in the water and fades distance into haze, cloud and
fog. The live preview and the final render use the same shader, so the preview cannot drift
from the result. Objects are signed-distance functions in that shader, so they cast shadows,
show in the water and fade into the haze.

The share link packs the whole scene (terrain recipe, brush strokes, sky, objects, camera)
into the URL hash, compressed with fflate. Nothing is sent to a server.

---

## How I built it

I planned the project, directed two agents, Kiro CLI and Claude Code (Anthropic's coding
agent), and made the decisions. Claude Code wrote most of the application code and tests.
Kiro wrote four of the ten specs and later wrote some shipped code. The repo's README states
who did what.

**Specs first.** `.kiro/specs/` holds ten specs, each with `requirements.md` (EARS acceptance
criteria), `design.md` and `tasks.md`. Claude Code wrote the six core-loop specs. Kiro's spec
mode wrote the other four (sample gallery, objects, atmosphere, terrain shaping) in sessions 8
to 11 on Nov 28, and finished the atmosphere task plan in session 13. A review by Claude Code
agents found 67 issues and 21 cross-spec conflicts in those four specs. Kiro revised the
atmosphere spec, and Claude Code revised the other three (commit `86d81ae`).

**Steering and hooks.** Three steering files (`product.md`, `tech.md`, `structure.md`) go into
every Kiro session: scope, stack, budgets, test conventions and folder ownership. Three hook
files (eight hooks) run when Kiro's agent saves a matching file: a shader smoke test, a README
feature-list refresh, and the property tests for the folder that changed.

**The usage limit.** Kiro's monthly limit was reached on Nov 28. While it was in force,
Claude Code built all four stretch features from the revised specs. The limit reset on Nov 30.
In sessions 17 to 22, Kiro verified and triaged 17 review findings, refreshed the docs, gave
two gallery samples a terrain shape, added the loading placeholder and a brush timing test,
and wrote `scripts/deployed-check.mjs`, which ran 32 checks against the live site. The limit
was reached again on Dec 1, while Kiro was drafting these submission texts.

**Tests.** 325 Vitest tests, including six properties (P1 to P6) taken from the specs'
acceptance criteria, checked with fast-check. A Playwright script drives the real app in
Chrome for 163 checks. `npm test` runs before every deploy.

---

## Challenges I ran into

**Kiro's test-layout blind spot.** In session 2, Kiro reported that no test covers replaying
a live sculpt. The test exists, in `src/app/sculptSync.test.ts`, outside the `src/terrain/`
folder the prompt pointed it at. In session 6, Kiro fixed this itself in steering: it added a
"Where tests live" table to `.kiro/steering/tech.md` mapping all 18 test files to their specs.
Session 7, the same prompt run again, cited the test and found no unmet must-have, though it
named one file that does not exist.

**The usage limit.** Kiro stopped mid-session on Nov 28, during the atmosphere spec revision.
The specs in the repo let Claude Code carry on from them, after revising three.

**The MCP server.** The Chrome DevTools MCP server is configured but has never run:
`chrome-devtools-mcp@1.14.0` needs Node 20.19.0 or newer and the machine has 20.12.1. Session
19 stopped at startup, and session 20 recorded the requirement in `tech.md`.

**The share-link budget.** Giving two gallery samples a terrain shape (session 21) took one
sample's link from under 260 characters to 278. Kiro raised that test's limit to 300 for the
two shaped samples and kept 260 for the other four.

---

## Accomplishments I'm proud of

The 60-second judge path works on the live site. Session 22's check ran it from a fresh
private window, through a preset, a sky, a material, Render and a downloaded 1280 × 720 PNG,
in about 10 seconds, then reopened a copied link in a second private window and got a
pixel-identical render.

The preview runs at the display's refresh rate (59.8 fps while orbiting, against a 30 fps
budget) on the integrated GPU it was measured on. The worst case, twelve of the largest
objects with four in chrome and four in glass, renders in about 5 seconds, inside the
20-second budget.

Each stretch feature has its requirements, design and task plan in `.kiro/specs/`, and a task
is ticked only once a test or a recorded check confirms it.

---

## What I learned

Specs that live in the repo, in a form both agents can read, kept the project moving when
Kiro was out: Claude Code revised three of them and built from them, following the same
steering.

A fix in steering lasts longer than a fix in a prompt. The "Where tests live" table in
`tech.md` fixed Kiro's blind spot in the next audit; rewording the prompt would have fixed
one session.

---

## What's next

Two checks are still open: opening a shared link on a real phone (so far tested only at phone
size in desktop Chrome), and a 0.8 to 1.1 second main-thread stall on a cold first load
(review finding N1). After that: more sky and material presets, and exporting larger renders.
[CHECK: keep or change the "after that" ideas]

---

## Built with

- WebGL2
- TypeScript
- React
- Vite
- Vitest
- fast-check
- fflate
- Playwright
- Kiro
- Claude Code
- GitHub Pages

---

## Try it out

- **Live demo:** https://dj-addy.github.io/cairn-landscape-studio/
- **Source code:** https://github.com/DJ-Addy/cairn-landscape-studio
- **Demo video:** [VIDEO URL]
