# Building a browser landscape studio with Kiro

_I wrote this post for Kiroween 2026. The project is Cairn, my entry in the Resurrection
category._

**Live demo:** https://dj-addy.github.io/cairn-landscape-studio/

**Source:** https://github.com/DJ-Addy/cairn-landscape-studio

Landscape programs of the late 1990s had a simple loop: raise a mountain, set a sky, pick a
rock or desert material, press render, and watch the image resolve out of coarse blocks into
something worth keeping as a wallpaper. The one I had in mind is Bryce, now proprietary Daz 3D
software; Cairn shares no code, artwork or assets with it. Programs of that era are hard to
run comfortably today, so I wanted the loop back in a browser.

Cairn is a WebGL2 ray marcher that uses the same shader for the live preview and the final
1280 × 720 render. The whole scene fits in the link. No install, no login, no server.

## Who built what

I planned the features, directed two agents and made the decisions. Claude Code (Anthropic's
coding agent) wrote most of the application code and tests, and the first `.kiro` specs,
steering, hooks and MCP config. Kiro CLI wrote the four newest specs, reviewed the steering,
hooks and terrain spec, fixed its own blind spot through steering, triaged review findings,
refreshed the docs, and in its last sessions wrote shipped code and a check for the live site.
Every Kiro session's output is in the repo, in `docs/kiro-sessions/`.

The build ran from the evening of Nov 27 to Nov 30. The first commit landed at 2:23 AM on Nov
28 and the last commit of the build at 9:52 PM on Nov 30.

## What was specced

I used Kiro's spec mode for the four stretch features: the sample gallery (session 8),
primitive objects (session 9), atmosphere (session 10, task plan finished in session 13) and
terrain shaping (session 11). Each spec has `requirements.md`, `design.md` and `tasks.md`. The
requirements are user stories with acceptance criteria in EARS form, each traced to a "done
when" line in the PRD, and the tasks cite those requirement numbers and are ticked only when a
test or a recorded check confirms them.

The six core-loop specs (terrain, sky, materials, renderer, export, app shell) came earlier,
from Claude Code. Kiro audited the terrain spec against the code (sessions 2 and 7) and traced
the four original property tests to their requirements in the terrain, materials and export
specs (sessions 3 and 5).

## What was vibe-coded

In Kiro: the documentation refresh in session 20, and in session 21 the loading placeholder
and a brush timing test, steered by `look.md` and `tech.md` rather than a spec. Outside Kiro,
Claude Code did the look development of the interface and the renders by conversation,
steered by the same `look.md`.

## The steering correction that worked

Three steering files (`product.md`, `tech.md`, `structure.md`) go into every Kiro session.
They carry the product scope, the test conventions, the performance budgets and the folder
ownership. Three more load when they apply: `shaders.md` for shader files, `look.md` for
styling, and `submission.md` by hand.

In session 2, I asked Kiro to map every task in the terrain spec to the code and tests. It
reported a gap: no test covers replaying a live sculpt. That test exists, in
`src/app/sculptSync.test.ts`, outside the `src/terrain/` folder the prompt pointed Kiro at.

Rather than tell Kiro where the test was, I asked it to fix the steering. In session 6 it
added a "Where tests live" table to `tech.md`, mapping all 18 test files to their specs and
main behaviour. Session 7 ran the session 2 prompt unchanged. Kiro cited
`src/app/sculptSync.test.ts` and found no unmet must-have. It made one new, smaller slip: it
named `src/app/framing.ts`, which does not exist.

The fix cost one extra session, and it reaches every later session that loads `tech.md`.
Correcting the prompt would have fixed that one audit.

## A prompt that worked

Session 18, Nov 30. Claude Code had built the gallery and terrain shaping from Kiro's specs,
and a review had produced 17 findings. I needed to know which were really fixed.

The prompt: "for each finding id … decide whether it is fixed in the current code, citing the
file and line or the test that proves it. Fix every finding that is still open … append a
section 'Status on Nov 30' … with one line per finding."

Kiro checked all 17 against the code and tests. 13 were already fixed, each with its evidence
(file, line or test name). The main-thread stall (N1) was investigated and left open with an
explanation, and three documentation findings went to the next session. The table is in
`docs/reviews/feature-verification/gallery-and-shaping.md`.

It worked because it gave a decision rule and asked for evidence. It did not ask whether
something "looked right"; it asked for file names and line numbers.

## The usage limit, twice

Kiro's monthly usage limit was reached on Nov 28, during session 13. That session was revising
the atmosphere spec from a review; it rewrote the requirements and design and wrote
`tasks.md` (16 tasks) before the message came: "You've reached your monthly usage limit."

The specs were not ready to build as written. A review by Claude Code agents had found 67
issues and 21 cross-spec conflicts in Kiro's four specs. Kiro revised the atmosphere spec in
session 13, and Claude Code revised the other three (commit `86d81ae`), because Kiro's own
revision sessions were stopped by the limit. Claude Code then built all four features from the
revised specs, following the same steering: atmosphere and objects on Nov 29, the gallery and
terrain shaping committed together on Nov 30.

The limit reset on Nov 30 and Kiro worked again from session 17. It was reached a second time
on Dec 1, in session 23, while Kiro was drafting the submission texts, including the first
draft of this post. Claude Code fact-checked and corrected those drafts. [CHECK: add anything
you edited by hand.]

Having the specs in the repo, in a form both agents could read, is what let the work carry on.

## The MCP episode

`.kiro/settings/mcp.json` configures the Chrome DevTools MCP server, so Kiro can open the app
in Chrome, read shader errors from the console, capture renders and check that nothing
reaches another host. Claude Code wrote that config in the first commit.

Session 19 tried to start the server and stopped at once. `chrome-devtools-mcp@1.14.0` needs
Node 20.19.0 or newer, and the machine runs Node 20.12.1. Session 20 recorded the requirement
in `tech.md`. The server has never run. The smoke test and the end-to-end script covered the
same ground, through `playwright-core` driving the Chrome already on the machine.

The lesson: start every configured tool once on the real machine before the first session
that needs it. Running `npx -y chrome-devtools-mcp@1.14.0` on day one would have shown the
version error.

## The property tests

Six properties from the specs' acceptance criteria run with fast-check in every `npm test`,
which gates every deploy: P1 (share-link round trip), P2 (terrain determinism), P3 (brush
bounds), P4 (material blend weights), P5 (objects in links) and P6 (the terrain shape pass).
Inside Kiro, hooks also run a folder's tests when Kiro saves a file there.

When session 3 ran the suites that hold P1 to P4, 2 of 121 tests failed, both in the Dunes
generator, which was mid-edit at the time; P2 passed. Session 5, after the change was
committed, reported 126 passed, 0 failed. [CHECK: your own takeaway about the property tests.]

## What shipped

- Terrain: a 256 × 256 heightmap, five presets, Randomize, and the same terrain for the same
  seed (P2)
- Sculpt brush: Raise, Lower and Smooth, with size and strength
- Sky: the sun on a dome, a haze slider, four sky presets
- Materials and water: five materials blended by height and slope (P4), and a water level
- A live preview at 30 fps or better (59.8 fps measured while orbiting on an integrated GPU),
  a progressive 1280 × 720 render in about 4 seconds, PNG download and the share link (P1)
- Atmosphere: cloud coverage and height, fog density and height
- Objects: six shapes and six finishes, in the render and in the link (P5)
- Sample gallery: six scenes, each thumbnail a small render of the scene
- Terrain shaping: Roughness, Erosion, and Terraces with Flatten (P6)
