# Devpost project description

Paste each section below into the matching Devpost field. The "Built with" tags go into the
tags box. The "Try it out" links go into the links section. Replace `[VIDEO URL]` with your
YouTube link once the video is uploaded.

---

## Inspiration

A landscape program from the late 1990s let you raise mountains, set a dramatic sky, choose a
rock or desert material, and watch the scene resolve into a finished image, pass by pass.
Running it today means tracking down old hardware or a compatibility layer. I wanted to bring
that loop back in a modern browser, with nothing to install and no account to create. The
result is Cairn.

The specific inspiration is Bryce, the 1990s landscape program, now proprietary Daz 3D
software. Cairn shares no code, artwork or assets with it.

---

## What it does

Open the URL. A mountain scene loads, already lit, with a live 3D preview running in the
browser. From there the whole loop takes under a minute:

1. Pick a terrain preset or press Randomize, then sculpt with a raise or lower brush.
2. Choose a sky preset (Dusk, Storm or Blood Moon) and drag the sun across the sky dome to
   place it where you want.
3. Pick a terrain material from the sphere swatches, and set the water level.
4. Press Render (or hit `R`). The image resolves from 16-pixel blocks to full resolution at
   1280 × 720, pass by pass, in about 4 seconds on an integrated GPU.
5. Click Download PNG, or click Copy link to get a URL that reopens this exact scene in any
   browser — including on a phone.

The renderer is a WebGL2 ray marcher: one fragment shader traces every pixel, marches toward
the sun for shadows, reflects rays off the water and fades distance into haze, cloud and
ground fog. The live preview and the final render compile the same shader, so the preview
cannot drift from the result. Placed objects — spheres, cubes, cylinders, cones, rings and
stacked-stone cairns — are signed-distance functions traced in the same shader, so they catch
shadows, show in the water and fade into the haze.

The share link compresses the whole scene (terrain recipe, brush strokes, sky, objects,
camera) into the URL hash with fflate. Nothing leaves the browser.

---

## How I built it

Four days, Nov 27–30, 2026. Kiro and Claude Code (Anthropic's coding agent) each did distinct
work; the split is stated plainly in the repo's README and in the Kiro write-up field.

**Specs first.** Kiro's spec mode wrote four feature specs (sample gallery, primitive objects,
atmosphere, terrain shaping, sessions 8–11 on Nov 28). Each has requirements in EARS form, a
design and a task plan. The other six specs were written by Claude Code as part of the initial
commit and reviewed by Kiro in sessions 1–7.

**Steering and hooks.** `.kiro/steering/` carries always-included context: scope, stack, test
conventions, folder ownership. Three hooks fire on file save: `shader-smoke` compiles shaders
in headless Chrome; `spec-readme` regenerates the README feature list; `property-tests` runs
the matching Vitest suite. The feature list regenerated within a second of Kiro saving
`requirements.md` in session 8, most likely by the hook (inferred — transcripts do not log
hook runs).

**The Kiro / Claude Code split.** Claude Code wrote the initial code, tests and `.kiro` files
(commits `a745b83` and `49e9269`, Nov 27–28). The Kiro usage limit was reached on Nov 28;
Claude Code built all four parity features from the specs while the limit was out. The limit
reset on Nov 30. In sessions 17–22, Kiro triaged 17 findings, updated docs, added two shaped
gallery samples and a loading placeholder, and wrote `scripts/deployed-check.mjs`, which ran
32 checks against the live site.

**Tests.** Six property-based tests (P1–P6) checked by fast-check. 325 unit tests in Vitest.

---

## Challenges I ran into

**The test layout blind spot.** In session 2, Kiro reported that no test covers the
live-sculpt replay. That test is in `src/app/sculptSync.test.ts`, outside the `src/terrain/`
folder Kiro had searched. The fix was to add a "Where tests live" table to the always-included
steering file. Session 7, run with the same prompt, found the test immediately.

**The usage limit.** Kiro's monthly limit was reached mid-session on Nov 28, stopping the
atmosphere spec revision. Claude Code built all four parity features from the existing specs.
The limit reset on Nov 30.

**The MCP server.** The Chrome DevTools MCP server is configured but has never run:
`chrome-devtools-mcp@1.14.0` requires Node 20.19.0 and the machine has 20.12.1. Session 19
ended at startup; session 20 added the Node requirement to `tech.md`.

**The share link budget.** Adding shaped terrain to two gallery samples in session 21 pushed
one sample's link from under 260 characters to 278. The fix was to raise the test limit to
300.

---

## Accomplishments I'm proud of

The 60-second judge path works as designed: open the live URL, change a preset and a sky, hit
Render, and have a downloaded 1280 × 720 PNG in well under a minute. Session 22's deployed
check confirmed this against the live site, running the full path in about 10 seconds. The
preview runs at around 60 fps on the integrated GPU I tested on, and the worst-case render
(12 large objects with chrome and glass in a storm with full cloud cover) finishes in under
20 seconds.

The spec-driven process meant every stretch feature shipped with its requirements traced, its
design documented and its acceptance criteria tested. The six property-based tests give a
baseline that runs in Vitest on every save.

---

## What I learned

Having the specs in the repo, in a format Kiro can read and write, made the usage-limit
episode much less painful than it could have been. When the limit paused Kiro, Claude Code
picked up the specs and built from them, following the same steering files. The handoff worked
because the specs were specific enough to build from and the steering was clear about
conventions.

The "Where tests live" episode showed that steering corrections need to target the agent's
mental model, not just the prompt. Adding the table to the always-included steering file fixed
the blind spot persistently, while rewriting the prompt would only have fixed one session.

---

## What's next

The name decision (Cairn vs. Cairn Landscape Studio) needs to be made before the repo goes
fully public — see the note in the planning docs. Beyond that, the two things the app still
does not do are a real-phone edit test (the phone viewer opens shared links but editing needs
a wider screen) and a sample gallery test on a physical iOS or Android device.

---

## Built with

- WebGL2
- TypeScript
- React 19
- Vite 6
- Vitest
- fast-check
- fflate
- Playwright
- Kiro
- Node.js

---

## Try it out

- **Live demo:** https://dj-addy.github.io/cairn-landscape-studio/
- **Source code:** https://github.com/DJ-Addy/cairn-landscape-studio
- **Demo video:** [VIDEO URL]

---

## Facts to check

| Claim | Source |
| --- | --- |
| "about 4 seconds on an integrated GPU" | `README.md` ("32 samples per pixel, about 4 s on an integrated laptop GPU") and performance table in `.kiro/steering/tech.md` ("3.9–4.1 s with all 32 samples") |
| "60 fps on the integrated GPU" | `.kiro/steering/tech.md` performance table ("59.8 fps while orbiting in the app") |
| "worst-case render... finishes in under 20 seconds" | `.kiro/steering/tech.md` ("worst-case objects link 4.9 s with all 32 in the app") — well inside 20 s; e2e confirms |
| "325 unit tests" | `KIRO_LOG.md` Nov 30, session 21: "325 unit tests" |
| "10 specs" | count of directories in `.kiro/specs/` (terrain, sky, materials, renderer, export, app-shell, atmosphere, objects, sample-gallery, terrain-shaping) |
| "four of the specs from scratch (sessions 8–11 on Nov 28)" | `KIRO_LOG.md` Nov 28, sessions 8–11 |
| "session 22 wrote `scripts/deployed-check.mjs`" | `KIRO_LOG.md` Nov 30, session 22 |
| "32 checks" in deployed-check | `KIRO_LOG.md` Nov 30, session 22: "32 of 32 checks passed" |
| "about 10 seconds" for the full judge path in deployed-check | `KIRO_LOG.md` Nov 30, session 22: "in about 10 s" |
| "commits `a745b83` and `49e9269`" | `git log` output |
| "Node 20.12.1" on the machine | `KIRO_LOG.md` Nov 30, session 20: "Node 20.12.1 confirmed" |
| "278 characters" for the pushed link | `docs/kiro-sessions/21-terraced-sample-placeholder-dab-test.txt`: "The link is 278 chars" |
| "Nov 27–30, 2026" date range | `git log` (first commit `a745b83` Nov 28 02:23, last commit `ec280f8` Nov 30 21:52) — note: code started Nov 27 evening per `KIRO_LOG.md` |
| "17 verification findings" | `KIRO_LOG.md` Nov 30, session 18: "Triage all 17 findings" |
