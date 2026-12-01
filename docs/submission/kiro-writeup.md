# How Kiro was used — Cairn, Kiroween 2026

This document covers every Kiro feature that shaped the Cairn build, with the repo path a
judge can open alongside it. Session transcripts are in `docs/kiro-sessions/`. The day-by-day
record is in `KIRO_LOG.md`.

---

## The Kiro / Claude Code split

This needs to be stated plainly, because the split matters for a Kiro hackathon.

Claude Code (Anthropic's coding agent) wrote the first version of the application code, all
tests and scripts, and the initial `.kiro` specs, steering, hooks and MCP config (commits
`a745b83` and `49e9269`, Nov 27–28). Kiro CLI then ran 22 sessions across Nov 28 and Nov 30.

Kiro's monthly usage limit was reached on Nov 28 (mid-session 13) and did not lift until Nov
30 (the monthly reset). During Nov 29, Claude Code built all four parity features (atmosphere,
primitive objects, sample gallery, terrain shaping) from the specs Kiro had written, and
revised three of those specs from an independent review — because Kiro's own revision sessions
were stopped by the limit.

From session 17 onward (Nov 30), Kiro worked again: it verified the gallery and
terrain-shaping fixes, triaged 17 findings, updated the README, the architecture doc and the
steering, took a fresh screenshot, wrote two shaped gallery samples and a loading placeholder
(session 21, commit `fd393b3`), and wrote and ran `scripts/deployed-check.mjs` against the
live site (session 22, commit `ec280f8`). Sessions 21 and 22 are the only commits where Kiro
wrote application code that shipped.

The `KIRO_TOOLS.md` file maps every build step — spec, test, script, shader, component — to
the Kiro feature that would own it and says what actually ran.

---

## Spec-driven development

`.kiro/specs/` holds ten specs, one per feature:

- Core loop (Claude Code wrote the initial files; Kiro reviewed them in sessions 1–7):
  `terrain`, `sky`, `materials`, `renderer`, `export`, `app-shell`
- Stretch goals (Kiro wrote these in spec mode, sessions 8–13):
  `sample-gallery`, `objects`, `atmosphere`, `terrain-shaping`

Each spec has three files: `requirements.md` (user stories and EARS acceptance criteria
traced to PRD "done when" lines), `design.md` (data models, module interfaces, testing
strategy) and `tasks.md` (an implementation plan whose tasks reference requirement numbers
and are ticked as work is confirmed).

Session 8 (sample gallery) illustrates the pattern: Kiro read the PRD, the existing specs
and the scene types, then wrote all three files in one pass. The gallery requirements capture
six PRD constraints as numbered acceptance criteria; the tasks reference those numbers. The
transcript is at `docs/kiro-sessions/08-gallery-spec.txt`.

Spec paths: `.kiro/specs/sample-gallery/`, `.kiro/specs/objects/`, `.kiro/specs/atmosphere/`,
`.kiro/specs/terrain-shaping/`

---

## Steering

`.kiro/steering/` holds five files:

- `product.md`, `tech.md`, `structure.md`: always included. They carry the product scope, the
  60-second judge path, the originality rules, the stack, every command, test conventions,
  performance budgets and folder ownership.
- `shaders.md`: auto-loaded when working in `src/render/`. It carries the one-shader rule,
  the CPU-mirror rule and step budgets.
- `look.md`: auto-loaded for styling and look-development work.
- `submission.md`: loaded manually before submitting.

Steering files give every session a consistent baseline without repeating it in the prompt,
and they are the right place to record corrections that persist across sessions. The
"Where tests live" episode above is the clearest example: a table added to `tech.md` in one
session fixed a blind spot for all subsequent sessions.

---

## Hooks

`.kiro/hooks/` has three hook files:

- `shader-smoke.json`: fires on `PostFileSave` when a file under `src/render/shaders/`
  changes. The action is an agent prompt: run the headless smoke test, report the console
  errors, map each one back to the shader line, and open the screenshot.
- `spec-readme.json`: fires on `PostFileSave`, `PostFileCreate` and `PostFileDelete` when a
  `requirements.md` changes. The action is `node scripts/readme-features.mjs`, which
  regenerates the README feature list from all ten specs.
- `property-tests.json`: four hooks, one each for `src/terrain/`, `src/scene/`,
  `src/objects/` and `src/materials/`. Each fires on `PostFileSave` and runs
  `npx vitest run <folder>`. They guard P1–P4 and P5–P6 on every edit.

In session 8, Kiro saved `sample-gallery/requirements.md` and the README feature list was
regenerated within about 0.2 seconds. The session could not run commands and the transcript
shows no README edit, so the `spec-readme` hook is the most likely cause. The transcripts
do not log hook runs, so this is inferred rather than shown.

---

## MCP

`.kiro/settings/mcp.json` configures the Chrome DevTools MCP server
(`chrome-devtools-mcp@1.14.0`). It auto-approves read and navigation tools: `list_pages`,
`navigate_page`, `take_screenshot`, `list_console_messages`, `list_network_requests` and
five others. `upload_file` is disabled.

The intended use: start the dev server, navigate to `http://localhost:5173/`, read shader
errors with `list_console_messages`, capture renders with `take_screenshot`, and confirm no
external requests with `list_network_requests`.

The MCP server has never run. `chrome-devtools-mcp@1.14.0` requires Node 20.19.0 or newer.
The dev machine runs Node 20.12.1. Session 19 tried to start it with `--require-mcp-startup`
and ended at startup. Kiro recorded the version requirement in `tech.md` during session 20
so the constraint would be visible to later sessions. The app, the unit tests and the smoke
test work on Node 20.12.1.

---

## Property-based tests

Six properties from the spec acceptance criteria, each identified by id in the test name:

| Id | Property | Spec requirement | Test file |
| --- | --- | --- | --- |
| P1 | Saving a scene to a link and loading it back gives the same scene | `export`, R2 | `src/scene/serialize.test.ts` |
| P2 | The same seed, preset and terrain shape always produce the same heightmap | `terrain`, R4 | `src/terrain/generate.test.ts` |
| P3 | No brush stroke pushes a height outside 0 to 1 | `terrain`, R7 | `src/terrain/brush.test.ts` |
| P4 | Material blend weights sum to 1 at every height and slope | `materials`, R2 | `src/materials/blend.test.ts` |
| P5 | A scene's objects survive the link round trip, in order | `objects`, R1 | `src/scene/serialize.test.ts` |
| P6 | The terrain shape pass is a no-op at neutral and keeps every height in [0, 1] | `terrain-shaping`, R7 | `src/terrain/shape.test.ts`, `src/terrain/generate.test.ts` |

P1 to P4 came from the PRD. P5 and P6 were added when the objects and terrain-shaping specs
were written. Each test name starts with its id ("P2: same seed and preset give the same
heightmap") so a failure traces directly to the spec requirement.

In session 3, Kiro was given this prompt and found all four tests: "This project has four
property-based tests named P1 to P4 … For each one, name the test file, the spec requirement
in `.kiro/specs` it traces to, and explain in one sentence what property fast-check is
checking. Then run exactly this command and report the pass/fail counts: `npx vitest run
src/terrain src/scene src/materials`." Kiro traced each property to the right file and
requirement, ran the suites, and reported 119 passed and 2 failed — both in Dunes terrain
generation, which was being changed while Kiro ran. Session 5 reran the same prompt after the
Dunes change was committed and reported 126 passed, 0 failed.

---

## A prompt that worked

Session 18 (Nov 30). The prompt, quoted from `KIRO_LOG.md`:

> "for each finding id … decide whether it is fixed in the current code, citing the file and
> line or the test that proves it. Fix every finding that is still open … append a section
> 'Status on Nov 30' … with one line per finding"

Kiro checked all 17 findings from the gallery and terrain-shaping review against the code and
tests, found 13 already fixed, and wrote the status table with evidence (file name and line,
or test name). The table is in `docs/reviews/feature-verification/gallery-and-shaping.md`.
The session changed no source files — the findings were already fixed by Claude Code and only
needed verification and documentation.

The prompt worked because it was specific about the output format ("append a section," "one
line per finding") and gave Kiro a clear decision rule ("decide whether it is fixed… citing
the file and line").

---

## Where Kiro went wrong, and how steering fixed it

**Session 2: the missing test.** Kiro was asked to map every task in
`.kiro/specs/terrain/tasks.md` to the code and tests. It reported a gap: "no automated
test checks that a live sculpt replays to the same heightmap." That test is in
`src/app/sculptSync.test.ts`. Kiro had searched `src/terrain/` and not looked elsewhere.
Transcript: `docs/kiro-sessions/02-terrain-spec-vs-code.txt`.

**Session 6: the fix.** I asked Kiro to add a "Where tests live" table to `tech.md`. It
read all 18 test files and `scripts/e2e.mjs`, built the table and appended it. No other part
of the file was touched. Transcript: `docs/kiro-sessions/06-steering-tests-map.txt`.

**Session 7: the fix confirmed.** The session 2 prompt, unchanged. Kiro cited
`src/app/sculptSync.test.ts` for the replay test and found no unmet must-have. It made one
new slip: it named `src/app/framing.ts`, which does not exist — `PRESET_VIEWS` is in
`src/app/presetViews.ts`. A smaller error and a different kind.
Transcript: `docs/kiro-sessions/07-terrain-audit-after-steering.txt`.

The pattern: a steering fix applies to every future session that includes the file. A prompt
rewrite only fixes one session.

---

## Vibe coding

Not everything was spec-driven. A few areas went through direct iteration:

- Interface art and swatch styling: the bevelled panels, the glossy sphere swatches, the sky
  dome control. Iterated with `ui-lab.html` and `render-test.html`, directed by `look.md`.
- Shader look development: the sun halo, the haze gradient, water reflectivity, cloud softness.
  Each iteration was a small shader edit followed by a smoke test screenshot.
- The loading placeholder added in session 21: Kiro read `index.html`, the CSS design tokens
  and the font stack, then wrote inline CSS with the studio background colour and the wordmark
  — iterating on the styling directly.

---

## Facts to check

| Claim | Source |
| --- | --- |
| "commits `a745b83` and `49e9269`, Nov 27–28" | `git log` |
| "22 sessions" | count of files in `docs/kiro-sessions/` (01 to 22; 23-submission-drafts.txt is the current session) |
| "four parity features… from the specs Kiro had written" | `KIRO_LOG.md` Nov 29 and "Other tools and pre-existing code" |
| "17 findings" | `KIRO_LOG.md` Nov 30, session 18 |
| "session 21, commit `fd393b3`" | `git log` |
| "session 22, commit `ec280f8`" | `git log` |
| "Sessions 21 and 22 are the only commits where Kiro wrote application code that shipped" | `KIRO_LOG.md` Nov 28–30; commits with "Kiro:" prefix before those are spec/steering/docs only |
| "119 passed and 2 failed" in session 3 | `docs/kiro-sessions/03-property-tests.txt`: "2 failed, 119 passed (121 total)" |
| "126 passed, 0 failed" in session 5 | `KIRO_LOG.md` Nov 28, session 5: "11 files and 126 tests passed, 0 failed" |
| "0.2 seconds" for the hook to fire in session 8 | `KIRO_LOG.md` Nov 28, session 8: "About 0.2 s after it saved `requirements.md`" |
| Node version 20.12.1 | `KIRO_LOG.md` Nov 30, session 20: "Node 20.12.1 confirmed"; also session 19 ending at startup |
| "18 test files" | count from the "Where tests live" table in `.kiro/steering/tech.md` and in `structure.md` |
| "`src/app/framing.ts`… does not exist" | `KIRO_LOG.md` Nov 28, session 7: "It made one new slip: it named `src/app/framing.ts`, which does not exist" |
