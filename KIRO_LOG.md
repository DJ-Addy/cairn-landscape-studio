# Kiro build log

A daily record of how Cairn was built with Kiro, kept for the Kiroween 2026 write-up and the
blog post. Fill in each day at the end of the day, from what actually happened. Leave a field
empty rather than guess.

For each day:

- **Specced:** which specs, requirements, designs or tasks were written or changed in Kiro
  (link the files in `.kiro/specs/`).
- **Vibe-coded:** what was built by conversation instead of from a spec (interface polish,
  shader look development, where iteration beats specification).
- **A prompt that worked:** the prompt, quoted, and what it produced.
- **Where Kiro went wrong, and how steering fixed it:** what went wrong, which file in
  `.kiro/steering/` changed, and what changed afterwards.

The "Plan" line under each date is the PRD schedule, kept for comparison; it is not a record
of what happened.

## Wed Nov 25, 2026

_Plan: register on Devpost, create the public repo with its license, start the Kiro project,
write the steering docs, request Kiro credits._

No work in this repository yet and no Kiro sessions (the repository was created on Nov 27).

## Thu Nov 26, 2026

_Plan: six specs, the app shell, the terrain generator and its property tests._

No work in this repository yet and no Kiro sessions (the repository was created on Nov 27).

## Fri Nov 27, 2026

_Plan: preview shader: ray-marched terrain, sky, sun and an orbit camera._

No Kiro sessions. Claude Code started the repository in the evening and wrote the first version of the app and the first `.kiro` specs, steering, hooks and MCP config (first commit a745b83, early on Nov 28).

## Sat Nov 28, 2026

_Plan: materials by height and slope, water, haze._

- **Specced:** in spec mode (`--mode spec`), Kiro wrote four new specs: `sample-gallery`
  (session 8), `objects` (session 9), `atmosphere` (session 10, finished in session 13) and
  `terrain-shaping` (session 11). Earlier in the day it reviewed the existing specs, steering and
  hooks (sessions 1 to 5).
- **Vibe-coded:** nothing in Kiro today. Kiro edited steering (session 6) and specs only, no
  application code.
- **A prompt that worked:** session 3 below: "This project has four property-based tests named
  P1 to P4 … For each one, name the test file, the spec requirement in .kiro/specs it traces to,
  and explain in one sentence what property fast-check is checking. Then run exactly this
  command and report the pass/fail counts: npx vitest run src/terrain src/scene src/materials".
  Kiro found all four tests, traced each to the right requirement and ran the suites.
- **Where Kiro went wrong, and how steering fixed it:** in session 2, Kiro reported that no test
  checks that a live sculpt replays to the same heightmap. That test exists, in
  `src/app/sculptSync.test.ts` (together with `src/terrain/heightfield.test.ts`), outside the
  `src/terrain` folder the prompt pointed it at. In session 6 Kiro fixed this in steering: it
  added a "Where tests live" table to `.kiro/steering/tech.md` (always included) that maps every
  test file to its spec. In session 7, the same audit prompt run again cited
  `src/app/sculptSync.test.ts` for the replay test and `src/scene/validate.ts` for the stroke
  caps, and found no unmet must-have. It made one new slip: it named `src/app/framing.ts`,
  which does not exist (`PRESET_VIEWS` is in `src/app/presetViews.ts`).

### Kiro sessions

Kiro CLI 3.7.0 on Windows 11, signed in with GitHub. Each session was a headless run,
`kiro-cli chat --v3 --no-interactive`, trusted only to read files (`fs_read`, `grep`, `glob`);
session 3 was also allowed `run_command` so it could run the tests. Kiro's full output, including
its tool calls, is saved in [`docs/kiro-sessions/`](docs/kiro-sessions/).

1. **Steering review** ([transcript](docs/kiro-sessions/01-steering-review.txt)).
   Prompt: read every file in `.kiro/steering` and `README.md`; summarize scope, non-goals,
   originality guardrails and performance budgets; list contradictions with the README.
   Answer: an accurate summary of scope, non-goals, guardrails and the budgets in `tech.md`
   (preview ≥ 30 fps, 720p final render under 20 s, terrain under 50 ms, dab under 4 ms, JS
   under 400 kB gzipped, no runtime network requests). It found one real gap:
   `.kiro/steering/structure.md` does not list `scripts/e2e.mjs`, which the README documents.
   It also flagged the README's "32 samples, about 4 s" note as a possible consistency risk
   against the 20 s budget (not a contradiction).
2. **Terrain spec against the code** ([transcript](docs/kiro-sessions/02-terrain-spec-vs-code.txt)).
   Prompt: map every task in `.kiro/specs/terrain/tasks.md` to the code in `src/terrain`, with
   the covering test file, and list unmet acceptance criteria.
   Answer: a task-by-task table marking nearly every task implemented, with files, exports and
   test files. Gaps it raised: no automated timing check for generation under 50 ms (task 2.5,
   R1) or for a brush dab plus patch upload under 4 ms (task 6.5, R6); the live-sculpt replay
   test it thought was missing (see "Where Kiro went wrong" above); and it could not confirm the
   60 000-point stroke cap from the terrain code alone (the cap is in `src/scene/validate.ts`,
   as `MAX_STROKE_POINTS`, alongside a replay-work cap, `MAX_STROKE_WORK`).
3. **Property tests P1 to P4** ([transcript](docs/kiro-sessions/03-property-tests.txt)).
   Answer: P1 link round-trip in `src/scene/serialize.test.ts` (export, Requirement 2); P2 same
   seed and preset give the same heightmap in `src/terrain/generate.test.ts` (terrain,
   Requirement 4); P3 brush keeps heights in [0, 1] in `src/terrain/brush.test.ts` (terrain,
   Requirement 7); P4 blend weights sum to 1 in `src/materials/blend.test.ts` (materials,
   Requirement 2). Its test run reported 119 passed and 2 failed, both in
   `src/terrain/generate.test.ts` for the Dunes preset (not P2). The Dunes generator was being
   changed while Kiro ran, so those failures belong to that in-progress edit, not to Kiro.
4. **Hooks and MCP review** ([transcript](docs/kiro-sessions/04-hooks-and-mcp.txt)).
   Prompt: for each hook in `.kiro/hooks`, explain its trigger, matcher and action and whether
   it works in this repo; review `.kiro/settings/mcp.json`.
   Answer: all seven hooks are wired correctly and every script they call exists
   (`shader-smoke` runs the headless render smoke test when a shader is saved; `spec-readme`
   refreshes the README feature list when a spec's requirements change; `property-tests` runs
   Vitest for `src/terrain`, `src/scene` or `src/materials` when a file there is saved). The
   Chrome DevTools MCP server config looks valid and auto-approves only read and navigation
   tools. Two low-priority notes: confirm that `{{filePath}}` is expanded in the
   `shader-smoke` prompt, and the property-test hooks call `npx vitest run` directly rather
   than `npm test`.

5. **Property tests P1 to P4, rerun** ([transcript](docs/kiro-sessions/05-property-tests-rerun.txt)).
   The same prompt as session 3, run again after the Dunes change and the other review fixes
   were committed (49e9269). Kiro traced P1 to P4 to the same files and requirements as before,
   and its test run reported 11 files and 126 tests passed, 0 failed. One small overstatement in
   its summary: it says the P4 weights "sum to exactly 1"; the test allows a tolerance of 1e-6.

Follow-ups from Kiro's review:
- Add `scripts/e2e.mjs` to `structure.md`: done in 49e9269.
- Add a timing check for terrain generation (50 ms): done in 49e9269 as a test in
  `src/terrain/generate.test.ts`. It fails only past 100 ms, because times rise when the test
  files run in parallel.
- Add a timing check for a brush dab plus patch upload (4 ms): still open; it has only been
  measured by hand.
- Rerun session 3 once the Dunes change has landed: done (session 5).

### More Kiro sessions, later on Nov 28

The repo was pushed to https://github.com/DJ-Addy/cairn-landscape-studio and deployed to
https://dj-addy.github.io/cairn-landscape-studio/ before these sessions.

6. **Steering fix** ([transcript](docs/kiro-sessions/06-steering-tests-map.txt)). Allowed to
   write files. Kiro added the "Where tests live" table to `.kiro/steering/tech.md`: all 18 test
   files plus `scripts/e2e.mjs`, each mapped to its spec and main behaviour.
7. **Terrain audit after the steering fix**
   ([transcript](docs/kiro-sessions/07-terrain-audit-after-steering.txt)). The session 2 prompt,
   unchanged. Result described under "Where Kiro went wrong" above.
8. **Sample gallery spec** ([transcript](docs/kiro-sessions/08-gallery-spec.txt)). Spec mode.
   Kiro wrote `.kiro/specs/sample-gallery/` (requirements in EARS form, design, a 7-task plan) for
   the PRD's first stretch item. About 0.2 s after it saved `requirements.md`, the README
   feature list was regenerated with the gallery added. The session could not run commands and
   its transcript shows no README edit, so the `spec-readme` hook is the likely cause; the
   transcript does not log hook runs, so this is inferred rather than shown.
9. to 11. **Objects, atmosphere and terrain-shaping specs**
   ([09](docs/kiro-sessions/09-objects-spec.txt), [10](docs/kiro-sessions/10-atmosphere-spec.txt),
   [11](docs/kiro-sessions/11-terrain-shaping-spec.txt)). Spec mode, three sessions run in
   parallel for more parity with classic landscape studios: primitive objects with chrome, glass
   and other materials; a cloud deck and ground fog; erosion, terraces and roughness. Running
   them in parallel got Kiro throttled ("Too many requests, client has been throttled"). The
   objects and terrain-shaping specs were complete; atmosphere had no `tasks.md`. Kiro added a
   `.config.kiro` file to each new spec folder.
12. **Atmosphere tasks, resumed** ([transcript](docs/kiro-sessions/12-atmosphere-tasks.txt)).
    Resuming the atmosphere session with `--resume-id` ran until the 20-minute timeout and ended
    with "Internal error (code -32603): server shut down unexpectedly"; a one-line test request
    soon after was refused with "The request was throttled by the service".
13. to 16. **Spec revisions from an independent review**
    ([13](docs/kiro-sessions/13-atmosphere-revision.txt) to
    [16](docs/kiro-sessions/16-terrain-shaping-revision.txt)). Claude Code review agents checked
    the four specs against the real code and confirmed 67 findings plus 21 cross-spec conflicts
    (in [`docs/reviews/spec-review/`](docs/reviews/spec-review/), with the cross-spec decisions in
    `decisions.md`). Kiro was asked to revise each spec from them, one at a time. In session 13 it
    rewrote the atmosphere requirements and design and wrote its `tasks.md` (16 tasks): neutral
    defaults so existing links render unchanged, the atmosphere block left out of links when it
    is at its defaults, and a compact "Air" tab for the new controls. Before it could add the
    review-response section, every session stopped with "You've reached your monthly usage
    limit". The objects, sample-gallery and terrain-shaping revisions (sessions 14 to 16) did not
    run for the same reason.

## Sun Nov 29, 2026

_Plan: progressive final render, cancel, PNG export._

No Kiro sessions: the monthly usage limit was still in force. Claude Code built the atmosphere,
primitive objects, sample gallery and terrain shaping from the specs Kiro wrote; see
[`KIRO_TOOLS.md`](KIRO_TOOLS.md) for the Kiro tool behind each step.

- **Specced:** nothing in Kiro.
- **Vibe-coded:** nothing in Kiro.
- **A prompt that worked:** none in Kiro.
- **Where Kiro went wrong, and how steering fixed it:** nothing new.

## Mon Nov 30, 2026

_Plan: sculpt brush, terrain and sky presets, share links._

Kiro worked again (Kiro CLI 3.7.1, same headless setup, now with `--trust-workspace` so the
repo's hooks and MCP config load, and `run_command` trusted so it could run the checks).

- **Specced:** no new specs. Kiro kept the task ticks and the status table for the gallery and
  terrain-shaping findings truthful.
- **Vibe-coded:** documentation (session 20), and in session 21 two shaped gallery samples, the
  loading placeholder and a timing test.
- **A prompt that worked:** session 18: "for each finding id … decide whether it is fixed in the
  current code, citing the file and line or the test that proves it. Fix every finding that is
  still open … append a section 'Status on Nov 30' … with one line per finding". Kiro checked
  all 17 findings against the code and tests, found 13 already fixed, and wrote the table with
  evidence.
- **Where Kiro went wrong, and how steering fixed it:** session 19 was asked to use the Chrome
  DevTools MCP server and stopped at startup, because `chrome-devtools-mcp@1.14.0` needs Node
  20.19 or newer and the machine has Node 20.12.1. Kiro recorded the requirement in
  `.kiro/steering/tech.md` (session 20), so later sessions know the MCP server's prerequisite.

### Kiro sessions on Nov 30

17. **Check the two major gallery fixes**
    ([transcript](docs/kiro-sessions/17-fix-selection-and-thumbnails.txt)). Kiro traced the fix
    for the object selection surviving a sample load (REG-01, G2) and for slow sample thumbnails
    on a cold profile (G1), found both already in the code with tests that cover them, and ran
    `npm run typecheck`, `npx vitest run` (324 tests) and `npm run build`. No files changed.
18. **Triage all 17 findings** ([transcript](docs/kiro-sessions/18-triage-and-fix-minor.txt)).
    Status table appended to `docs/reviews/feature-verification/gallery-and-shaping.md`: 13
    fixed earlier (with file, line or test), the main-thread stall N1 investigated and left
    open, and the three documentation findings deferred to the next session.
19. **Docs through the MCP server** ([transcript](docs/kiro-sessions/19-docs-and-mcp-screenshot.txt)).
    Run with `--require-mcp-startup`; the Chrome DevTools MCP server failed to start (Node
    version), so the session ended before any work.
20. **Docs and screenshot** ([transcript](docs/kiro-sessions/20-docs-and-screenshot.txt)). Kiro
    regenerated `docs/screenshot.png` with `scripts/smoke.mjs`, rewrote the README's controls
    and "How Kiro was used" sections, recorded the MCP server's Node requirement, fixed the
    stale numbers in `docs/architecture.md` and `.kiro/steering/submission.md`, and ran the
    README check, typecheck and tests.
21. **Kiro's first shipped code** ([transcript](docs/kiro-sessions/21-terraced-sample-placeholder-dab-test.txt)).
    Kiro did terrain-shaping task 11.1 (Rust Plateau gets six terraces, Frost Table gets
    erosion; finals in 5.5 s and 4.6 s), added the static loading placeholder in `index.html`
    so a cold load is never blank, and added the brush-dab timing test (0.19 ms against 4 ms).
    It ran typecheck, 325 unit tests, the build and all 163 e2e checks. Along the way it found
    that `npm run smoke -- --page "…#final&w=…"` splits on `&` in the shell and switched to
    calling `node scripts/smoke.mjs` directly. Commit fd393b3.
22. **Checks on the deployed site** ([transcript](docs/kiro-sessions/22-deployed-site-check.txt)).
    Kiro wrote `scripts/deployed-check.mjs` (`npm run deployed-check`): fresh private Chrome
    contexts against the live URL. 32 of 32 checks passed: the judge path from load to a
    downloaded 1280 x 720 PNG in about 10 s, a copied link reopened in a second private window
    rendering a pixel-identical PNG, a gallery sample opening, no console errors and no requests
    to other hosts. It ticked app-shell 7.2 and export 6.1 with the numbers and left export 6.2
    and sample-gallery 6.2 open, since both need a real phone.

## Tue Dec 1, 2026

_Plan: interface art pass, deploy to the host, feature freeze._

Kiro's monthly usage limit was reached again, during session 23.

- **Specced:** nothing.
- **Vibe-coded:** the first drafts of the submission texts (session 23), in `docs/submission/`.
- **A prompt that worked:** nothing new; see session 23 for what went wrong.
- **Where Kiro went wrong, and how steering fixed it:** session 23's drafts broke rules its
  prompt stated:
  - The video voiceover said "The whole project was built with Kiro".
  - The social posts credited Kiro with the unit tests.
  - The vibe-coding sections described Claude Code's look development as Kiro's.
  - The Inspiration line in the blog praised the original program instead of crediting it
    plainly.

  It also invented details:
  - a property test finding an Erosion edge case;
  - the builder's "first instinct";
  - a `require()` check that could not work;
  - a terrain preset that is really a gallery sample;
  - an "Add" button.

  No steering change was made: the session ended on the usage limit. Claude Code
  fact-checked the drafts against the repo and rewrote them.

### Kiro session on Dec 1

23. **Submission drafts** ([transcript](docs/kiro-sessions/23-submission-drafts.txt)). Kiro
    wrote seven drafts in `docs/submission/` from the repo's records:
    - an index;
    - the Devpost description;
    - the Kiro write-up;
    - the disclosure;
    - a video script under three minutes;
    - a blog post;
    - two social posts.

    It was trimming the write-up to length when it stopped with "You've reached your monthly
    usage limit". Claude Code then fact-checked every claim against the code, the records and
    the transcripts. Its review agents raised 162 findings across the seven drafts, and 77 of
    the 79 that were independently re-checked held up. Claude Code rewrote the drafts from them.
    Kiro's drafts are in commit 07ca039 (restored from Claude Code's reads of them, because
    the corrections had overwritten them before they were committed); the corrected versions
    are in the commit after it.

## Wed Dec 2, 2026

_Plan: bug fixes on a second machine and browser, README, Kiro write-up, blog post._

- **Specced:**
- **Vibe-coded:**
- **A prompt that worked:**
- **Where Kiro went wrong, and how steering fixed it:**

## Thu Dec 3, 2026

_Plan: record and cut the video, upload it, fill in the Devpost form, post on social, submit._

- **Specced:**
- **Vibe-coded:**
- **A prompt that worked:**
- **Where Kiro went wrong, and how steering fixed it:**

## Other tools and pre-existing code

The submission form asks for pre-existing code to be disclosed. Note here any code, docs or
assets that were written outside Kiro or before the hackathon, and by what.

- No code from before the hackathon is used. Everything in the repo was written from Nov 27,
  2026 onward.
- Claude Code (Anthropic's coding agent) wrote the first version of the application code, the
  tests and scripts, and the first `.kiro` specs, steering, hooks and MCP config (Nov 27 and 28,
  commits a745b83 and 49e9269). Kiro was then used for the sessions logged above.
- Kiro CLI's monthly usage limit was reached on Nov 28 and, at the time, was not expected to
  lift before the deadline, so the parity features (atmosphere, primitive objects, sample
  gallery, terrain shaping) were implemented by Claude Code from the specs Kiro wrote. Claude
  Code also revised the objects, sample-gallery and terrain-shaping specs from the review
  (commit 86d81ae), because Kiro's own revision sessions were stopped by the limit. The limit
  lifted on Nov 30 (the monthly reset) and Kiro was used again from session 17. It was reached
  again on Dec 1, during session 23, and Claude Code fact-checked and rewrote the submission
  drafts that session had written.
- Commits whose subject starts with "Kiro:" contain Kiro's session output, committed by Claude
  Code, which is why they also carry a Claude Code co-author line. [`KIRO_TOOLS.md`](KIRO_TOOLS.md)
  maps every step to the Kiro feature that would run it and records what actually ran.
- Fonts: Saira and Michroma (SIL Open Font License 1.1), bundled from the @fontsource npm
  packages. No other third-party assets.
