# Kiro tools map

This file maps each piece of Cairn's build to the Kiro feature that drives it, and says plainly
what actually ran. Kiro CLI's monthly usage limit was reached on Nov 28, 2026, and it resets on
Dec 28, after the submission deadline, so the parity features (atmosphere, primitive objects,
sample gallery, terrain shaping) are being implemented by Claude Code from the specs Kiro wrote.
The rows below record which Kiro tool would run each step inside Kiro, so the work can be
replayed in Kiro later and so a reader can see how the repo's `.kiro` setup covers it.

**Column meanings**

- **Kiro tool**: the Kiro feature that owns this step: spec mode (requirements, design and
  tasks in `.kiro/specs/`), task execution from `tasks.md`, steering (`.kiro/steering/`), agent
  hooks (`.kiro/hooks/`), the Chrome DevTools MCP server (`.kiro/settings/mcp.json`), or vibe
  (conversational) coding.
- **What ran**: what actually happened. "Kiro" means a Kiro CLI session did it (transcripts in
  [`docs/kiro-sessions/`](docs/kiro-sessions/) and the story in [`KIRO_LOG.md`](KIRO_LOG.md)).
  "Claude Code" means Claude Code did it while following the same spec, steering and checks.
  "Hook command, run by hand" means the hook's exact command was run manually, because the hook
  only fires inside Kiro.

## Done in Kiro (Nov 28)

| Step | Kiro tool | What ran |
| --- | --- | --- |
| Review steering against the README | Steering (`product.md`, `tech.md`, `structure.md`) | Kiro, session 1 |
| Audit the terrain spec against the code | Spec (`terrain/tasks.md`) | Kiro, sessions 2 and 7 |
| Trace and run the P1 to P4 property tests | Property-based testing; `run_command` | Kiro, sessions 3 and 5 |
| Review the hooks and the MCP config | Hooks, MCP | Kiro, session 4 |
| Fix the audit's blind spot with a test map | Steering (`tech.md`, "Where tests live") | Kiro, session 6 |
| Refresh the README feature list when a spec changes | Hook `spec-readme` (on save of `requirements.md`) | Kiro hook fired during sessions 8 and 13 |
| Spec the sample gallery | Spec mode | Kiro, session 8 |
| Spec primitive objects, atmosphere, terrain shaping | Spec mode | Kiro, sessions 9 to 11 |
| Revise the atmosphere spec from review; write its tasks | Spec mode | Kiro, session 13 (stopped by the usage limit) |

## Parity features, built after the limit

Rows are added as each feature is built. For each task: the Kiro tool that would run it, the
hooks that would fire, and what actually ran.

### Atmosphere (Nov 28-29)

Spec: `.kiro/specs/atmosphere/` (all 10 tasks ticked). Steering in play for every row:
`product.md`, `tech.md`, `structure.md` (always); `shaders.md` (fileMatch, for every save under
`src/render/`); `look.md` (auto, for the Air page and the render look). Decisions followed:
`docs/reviews/spec-review/decisions.md` items 2 to 6. Tasks 1.1 to 3.1 and the first draft of
4.1 were written by Claude Code in an earlier session of this run; this session re-verified them
(the whole test suite, plus the pixel comparison with the previous commit) before going on.

| Step | Kiro tool | Hooks that would fire | MCP (Chrome DevTools) | What ran |
| --- | --- | --- | --- | --- |
| Neutral-default baseline (before any change) | Vibe coding, steered by `tech.md` (render-test) | none | `navigate_page` to `render-test.html` (default, each preset, `#final&w=1280&h=720`) and the app, `take_screenshot` | Claude Code: `shots/atm/cap.mjs` against an export of the previous commit and the working tree; `shots/atm/diff.mjs` per image |
| 1.1 `AtmosphereState`, `DEFAULT_ATMOSPHERE`, `normalizeAtmosphere`, `scene.arb.ts` | Spec task execution (`atmosphere/tasks.md` 1.1) | `property-tests-scene` (saves in `src/scene/`) | none | Claude Code (earlier session); re-run here: `npx vitest run` (all 18 files), the `property-tests-scene` command `npx vitest run src/scene` by hand |
| 1.2 range constants, sparse `linkJson`, link tests | Spec task execution (1.2) | `property-tests-scene` | none | Claude Code (earlier session); re-run: `npx vitest run src/scene`, `npm run typecheck` |
| 2.1 presets suggest clouds and fog | Spec task execution (2.1) | none (no hook watches `src/sky/`) | none | Claude Code (earlier session); re-run: `npx vitest run src/sky` |
| 3.1 `effectiveCloudCover`, `cloudAltitudeScale`, `uGroundFog` | Spec task execution (3.1) | `shader-smoke` (save of `src/render/shaders/common.glsl`) | `list_console_messages` on `render-test.html` | Claude Code (earlier session); re-run: `npx vitest run src/render`, the shader-smoke command by hand |
| 4.1 `groundFog`, `applyAtmosphere`, render-test options | Spec task execution (4.1), steering `shaders.md` | `shader-smoke` (saves of `sky.glsl`, `shade.glsl`) | `navigate_page` to `render-test.html#sky=storm&fog=0.8&fogh=0.3`, `take_screenshot`, `list_console_messages` | Claude Code: `npm run smoke -- --page render-test.html --out shots/atm/atm-fog.png` and the storm-fog URL; the hook's command by hand after each shader save; screenshots opened; neutral pixel comparison (identical) |
| 4.2 budgets: bench, final, compile, first lit frame | Spec task execution (4.2) | none (renderer `design.md` is not a `requirements.md`) | `navigate_page` to `#bench`, `#final&w=1280&h=720`, `#compile` with the maximum atmosphere; `evaluate_script` to read `__cairn.stats` | Claude Code: `shots/atm/bench-ab.mjs` (HEAD and working tree alternating), `shots/atm/compile-ab.mjs`, `shots/atm/firstlit-ab.mjs` on both builds; numbers in `renderer/design.md` |
| 5.1 `withSkyPreset`, `withAtmosphere`, view model, UI lab | Spec task execution (5.1) | none (`src/app`, `src/ui` have no hook) | none | Claude Code: `npx vitest run src/app/framing.test.ts`, `npx vitest run src/scene src/sky`, `npm run typecheck` |
| 5.2 `PagedSlab`, Sun and Air pages | Spec task execution (5.2), steering `look.md` | none | `navigate_page` to the app, `resize_page` to 1440 x 900, 1280 x 630 and 700 x 900, `click` on `sky-tab-air`, `take_screenshot` | Claude Code: `npm run smoke -- --page index.html --out shots/atm/atm-ui.png`; `scripts/smoke.mjs --eval` screenshots of both pages at three sizes, opened and cropped; `shots/atm/rackprobe.mjs` slab heights |
| 6.1 e2e: pages, pixel diffs, undo, link, phone, five sizes | Spec task execution (6.1) | none | none (the e2e script drives Chrome itself); `list_network_requests` would confirm no external requests | Claude Code: `npm run e2e` (75 checks pass, 61 before) and `node scripts/e2e.mjs --shots` |
| Look pass: each preset and three manual skies | Steering `look.md` (vibe coding) | `shader-smoke` would fire on any constant change (none was needed) | `navigate_page` + `take_screenshot` per look | Claude Code: `shots/atm/cap.mjs` 1280 x 720 finals of each preset with its atmosphere, dusk valley fog, heavy storm, clear day with a high thin deck, the eye inside the fog, a dive; all opened |
| 6.2 docs, review response, README | Spec task execution (6.2); steering updates by hand | `spec-readme-on-save` (save of `atmosphere/requirements.md`) | none | Claude Code: `node scripts/readme-features.mjs` (the hook's command, by hand), then `--check` |
| Final gate | Vibe coding | none | none | Claude Code: `npm run typecheck`, `npm test` (192 tests), `npm run build` (134.3 kB gz JS), `npm run e2e` (75/75), `npm run smoke` |

### Atmosphere verification fixes (Nov 29)

Two independent verifications of the atmosphere build reported five findings; each was
reproduced before it was fixed (`atmosphere/tasks.md` wave 7, and the design's Review
response). Same steering as above; `.kiro/specs/objects/` was not touched because another
engineer owns it.

| Step | Kiro tool | Hooks that would fire | MCP (Chrome DevTools) | What ran |
| --- | --- | --- | --- | --- |
| Reproduce all five findings | Vibe coding, steered by `look.md`, `tech.md` | none | `resize_page` to 16 sizes and `evaluate_script` to count title lines; `take_snapshot` (accessibility tree) at 700 x 900; `navigate_page` to `render-test.html#cover=…` and Dunes with Storm's fog, `take_screenshot` | Claude Code: `shots/atm-fix/titles.mjs`, `headfit.mjs` (title and head widths), `aria.mjs` (Playwright `ariaSnapshot`), `holes.mjs` (open sky and island light per preset), smoke screenshots of Dunes under Storm; `grep` for `applyHaze` / `fogSky` |
| 7.1 objects spec drift (ATM-CC-1) | Spec mode (`atmosphere/design.md` Docs Touched and Review response) | none | none | Claude Code: recorded the replacement wording for the objects spec's owner; the objects spec itself left open |
| 7.2 one-line slab titles (LAYOUT-1) | Spec task execution (7.2), steering `look.md` | none | `resize_page` 1024 x 768 and 1093 x 551, `click` `sky-tab-air`, `take_screenshot` | Claude Code: `studio.css` narrow-rack rule; `titles.mjs` at 16 sizes (all one line); `rackPageChecks` gains 1024 x 768 and `probeHeads`; head crops opened |
| 7.3 stacked pages as named groups (A11Y-1) | Spec task execution (7.3) | none | `take_snapshot` at 1440 x 900 and 700 x 900 | Claude Code: `PagedSlab` with `STACKED_QUERY`; `aria.mjs` before and after; two e2e `ariaSnapshot` checks |
| 7.4 overcast light, fog on low land (LOOK-1, LOOK-2) | Spec task execution (7.4), steering `shaders.md` (`uniforms.ts` is under `src/render/`) and `look.md` | none (no GLSL saved; the property-tests hooks do not watch `src/render` or `src/app`) | `navigate_page` to `render-test.html#sky=…&atm=…&cover=0…1` and `#final&w=1280&h=720&png&cover=1`, `take_screenshot` | Claude Code: `OVERCAST_COVER` tried at 1.1, 1.2, 1.25 and 1.35 (open sky 1.8 %, 0.5 %, 0.1 %, 0.0 %); `overcastLight`; `fogHeightFor` / `withFogForTerrain`; `npx vitest run src/render src/app`; the app driven through Storm then Dunes and the reverse (fog height 0.063 both ways); finals opened |
| Neutral default and budgets | Spec task execution (4.2's checks again), steering `tech.md` | none | `navigate_page` to `#bench` and `#final&w=1280&h=720` | Claude Code: `shots/atm/cap.mjs` on the previous commit's export and the working tree (10 renders, all 0 differing pixels); `shots/atm/bench-ab.mjs` 5 rounds of `#bench`, 3 of `#final` |
| Docs | Spec mode; steering edited by hand | `spec-readme-on-save` (save of `atmosphere/requirements.md`) | none | Claude Code: requirements R1.7, R3.1, R3.2, R4.6; design, tasks wave 7, architecture, tech, structure, submission, sky and renderer designs, README; `node scripts/readme-features.mjs` (the hook's command, by hand: no change) and `--check` |
| Final gate | Vibe coding | none | none | Claude Code: `npm run typecheck`, `npm test` (195 tests), `npm run build` (134.6 kB gz JS), `npm run e2e` (77/77), `npm run smoke` |
