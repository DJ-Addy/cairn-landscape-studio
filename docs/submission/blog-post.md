# Building a browser landscape studio with Kiro

_This post was written for Kiroween 2026. The project is Cairn, my entry in the Resurrection
category._

---

The 1990s desktop landscape programs had a specific kind of magic: you could raise a mountain,
set a dramatic sky, choose a rock or desert material, press render, and watch the image resolve
out of coarse blocks into something worth saving as a wallpaper. Bryce, the landscape program
that ran on a Power Mac, did this better than anything else at the time. Running it today means
tracking down old hardware or a compatibility layer.

I wanted to bring that loop back in a modern browser. The result is Cairn, a WebGL2 ray marcher
that runs the same shader for the live preview and the final 1280 × 720 render. The whole scene
fits in a URL hash. No install, no login, no server.

**Live demo:** https://dj-addy.github.io/cairn-landscape-studio/
**Source:** https://github.com/DJ-Addy/cairn-landscape-studio

---

## The build: four days, Nov 27–30

The first commit landed at 2:23 AM on Nov 28. The last feature commit at 9:52 PM on Nov 30.
The project ran entirely through Kiro and Claude Code; I planned the features, directed the
sessions and made the decisions.

**What was specced.** I used Kiro's spec mode to write four feature specs: the sample gallery
(session 8), primitive objects (session 9), atmosphere (session 10, finished session 13) and
terrain shaping (session 11). Each produced `requirements.md`, `design.md` and `tasks.md`. The
requirements are in EARS form — "The system shall…" — and each one traces to a "done when" line
in the original PRD. The tasks reference requirement numbers and get ticked as work is confirmed.

The six core-loop specs (terrain, sky, materials, renderer, export and app-shell) were written
earlier by Claude Code as part of the initial commit, and Kiro reviewed them in sessions 1–7.

**What was vibe-coded.** The shader look: the sun halo shape, how the haze gradient bleeds into
the horizon, the softness of the procedural cloud deck, the water reflectivity. These were
iterated with small shader edits followed by smoke test screenshots, not specced. The loading
placeholder added in session 21 was similar: Kiro read the HTML, the CSS tokens and the font
stack, and wrote inline CSS for a dark background with the wordmark — adjusting on the fly
rather than writing a spec for it.

---

## The steering correction that worked

Steering files in `.kiro/steering/` are always included in every Kiro session. They carry
the product scope, the test conventions, the performance budgets and the folder ownership.

In session 2, I asked Kiro to map every task in the terrain spec to the code and tests. It
reported a gap: no test covers the live-sculpt replay. That test exists in
`src/app/sculptSync.test.ts`. Kiro had searched `src/terrain/` and not looked elsewhere.

My first instinct was to tell Kiro where the test was and move on. Instead, I asked it to fix
the steering: session 6 added a "Where tests live" table to `tech.md`, mapping all 18 test
files to their specs and main behaviour. I then ran session 7 with the unchanged session 2
prompt. Kiro cited `src/app/sculptSync.test.ts` correctly and found no unmet must-have.

The fix took one extra session but applied to every session that came after. If I had just
corrected the prompt, the same blind spot would have been possible in any future session that
searched `src/terrain/` for a terrain-related test.

---

## A prompt that worked

Session 18 (Nov 30). The gallery and terrain-shaping features had been built by Claude Code
from Kiro's specs, and an independent review had produced 17 findings. I needed to know which
were already fixed.

The prompt: "for each finding id … decide whether it is fixed in the current code, citing the
file and line or the test that proves it. Fix every finding that is still open … append a
section 'Status on Nov 30' … with one line per finding."

Kiro checked all 17 findings against the code and tests. 13 were already fixed, with specific
evidence for each (file, line or test name). The main-thread stall finding (N1) was
investigated and left open with an explanation. Three documentation findings were deferred to
the next session. The status table is in
`docs/reviews/feature-verification/gallery-and-shaping.md`.

The prompt worked because it combined a clear decision rule, a specific output structure and a
path for open items. It did not ask Kiro to judge whether something "looked right" — it asked
for file names and line numbers.

---

## The usage limit

Kiro's monthly usage limit was reached on Nov 28, mid-session 13. Session 13 was revising the
atmosphere spec from an independent review; it got through the requirements and design rewrites
and was about to add a review-response section when the message came: "You've reached your
monthly usage limit."

Claude Code built all four parity features from the existing specs — atmosphere, primitive
objects, sample gallery, terrain shaping — one per commit on Nov 29, following the same
steering. The limit reset on Nov 30. Kiro was used again from session 17.

The specs from sessions 8–11 were specific enough that the handoff worked without additional
guidance. The same steering files that Kiro followed when speccing were available when Claude
Code built, so the conventions held.

---

## The MCP episode

`.kiro/settings/mcp.json` configures the Chrome DevTools MCP server so Kiro can open the app
in headless Chrome, read shader errors from the console and check that nothing makes external
requests. I set it up expecting to use it for shader look development.

Session 19 tried to start the server and ended immediately. The server
(`chrome-devtools-mcp@1.14.0`) requires Node 20.19.0 or newer. The machine runs Node 20.12.1.
Session 20 recorded the Node requirement in `tech.md` ("Node version requirement:
`chrome-devtools-mcp@1.14.0` requires Node 20.19.0 or newer") and added the same note to the
README. The server has never run. The smoke test and the e2e script covered the same ground —
they use the same Chrome or Edge that is already installed on the machine, through
`playwright-core` with no bundled browser download.

The lesson from this: the MCP config and the installed tools need to be validated on the
actual machine before the first session that depends on them. A quick `node -e "require('chrome-devtools-mcp')"` check on day one would have caught it.

---

## The property-based tests

Six properties from the spec acceptance criteria run in Vitest with fast-check on every save:
P1 (share link round-trip), P2 (terrain determinism), P3 (brush bounds), P4 (material blend
weights), P5 (objects in links), P6 (terrain shape invariants). Each test name starts with its
id. When session 3 ran them, 2 of the 121 tests failed — both in the Dunes terrain generator,
which was being changed while the session ran. Session 5, after the change was committed,
reported 126 passed, 0 failed.

The property tests are the part of the build I would add earlier next time. They caught the
Dunes issue as soon as the generator changed, without any explicit test for Dunes. P6 — "the
terrain shape pass is a no-op at neutral and keeps every height in [0, 1]" — was added with
the terrain-shaping spec and found a subtle edge case in the Erosion pass on first run.

---

## What shipped

Seven must-haves and all four stretch goals, in four days:

- Terrain: 256 × 256 heightmap, five presets, Randomize, same seed every time (P2)
- Sculpt brush: Raise, Lower, Smooth with size and strength
- Sky: sun on a dome, haze slider, three sky presets
- Materials and water: five materials blended by height and slope (P4), adjustable water level
- Live preview at 30 fps; progressive render at 1280 × 720 (around 4 s typical); PNG download and share link (P1)
- Atmosphere: Clouds, Cloud height, Fog, Fog height
- Primitive objects: six kinds, six finishes, in the render and the link
- Sample gallery: six scenes, thumbnails that are small renders of each
- Terrain shaping: Roughness, Erosion, Terraces with Flatten

---

## Facts to check

| Claim | Source |
| --- | --- |
| "2:23 AM on Nov 28" first commit | `git log`: `a745b83`, 2026-11-28 02:23:30 |
| "9:52 PM on Nov 30" last feature commit | `git log`: `ec280f8`, 2026-11-30 21:52:42 |
| "four feature specs… sessions 8–11" | `KIRO_LOG.md` Nov 28 |
| "18 test files" | `.kiro/steering/tech.md` "Where tests live" table |
| "17 findings" | `KIRO_LOG.md` Nov 30, session 18 |
| "13 were already fixed" | `KIRO_LOG.md` Nov 30, session 18: "found 13 already fixed" |
| "You've reached your monthly usage limit" | `KIRO_LOG.md` Nov 28, session 13 |
| "Nov 29… Claude Code built all four parity features" | `KIRO_LOG.md` Nov 29 |
| "2 of the 121 tests failed" in session 3 | `docs/kiro-sessions/03-property-tests.txt`: "2 failed, 119 passed (121 total)" |
| "126 passed, 0 failed" in session 5 | `KIRO_LOG.md` Nov 28, session 5 |
| "around 4 s typical" render time | `.kiro/steering/tech.md` ("3.9–4.1 s with all 32 samples") |
| "30 fps on the integrated GPU" preview | `.kiro/steering/tech.md` ("59.8 fps while orbiting") |
| "Node 20.12.1" | `KIRO_LOG.md` Nov 30, session 20: "Node 20.12.1 confirmed" |
| "Node 20.19.0 or newer" required | `README.md` "MCP" note; `KIRO_LOG.md` Nov 30 |
| Six core-loop specs written by Claude Code | `KIRO_LOG.md` Nov 27: "Claude Code started the repository… wrote the first… `.kiro` specs" |
