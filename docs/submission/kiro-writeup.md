# How Kiro was used

Every Kiro session's full output is in `docs/kiro-sessions/`, and the day-by-day record is in
`KIRO_LOG.md`. `KIRO_TOOLS.md` maps each build step to the Kiro feature that would own it and
records what actually ran.

## Who did what

I planned the project, directed two agents and made the decisions. Claude Code (Anthropic's
coding agent) wrote most of the application code and tests, and the first `.kiro` specs,
steering, hooks and MCP config (commits `a745b83` and `49e9269`, Nov 27 and 28).

Kiro CLI ran 23 headless sessions: 1 to 16 on Nov 28, 17 to 22 on Nov 30, and 23 on Dec 1.
Sessions 12, 14 to 16 and 19 stopped on an error before doing any work. Kiro wrote four specs,
reviewed steering, hooks and the terrain spec, fixed its own blind spot through steering,
triaged review findings, refreshed the docs, and wrote shipped code (session 21) and a check
script for the live site (session 22).

Kiro's monthly usage limit was reached on Nov 28, during session 13. While it was in force,
Claude Code revised three of Kiro's specs (commit `86d81ae`) and built all four stretch
features from them. The limit reset on Nov 30 and Kiro worked again from session 17. It was
reached again on Dec 1, in session 23, while Kiro was drafting these submission texts; Claude
Code then fact-checked and corrected the drafts.

## Spec-driven development

`.kiro/specs/` holds ten specs, each with `requirements.md` (user stories and EARS acceptance
criteria traced to the PRD), `design.md` and `tasks.md` (tasks that cite requirement numbers
and are ticked only once a test or a recorded check confirms them).

- Core loop, written by Claude Code: `terrain`, `sky`, `materials`, `renderer`, `export`,
  `app-shell`. Kiro audited the terrain spec against the code (sessions 2 and 7).
- Stretch features, written by Kiro in spec mode: `sample-gallery` (session 8), `objects`
  (9), `atmosphere` (10, task plan finished in 13) and `terrain-shaping` (11).

A review by Claude Code agents found 67 issues and 21 cross-spec conflicts in Kiro's four
specs (`docs/reviews/spec-review/`). Kiro revised the atmosphere spec from it in session 13;
the limit stopped the other three revisions, so Claude Code made them.

## Steering

`.kiro/steering/` holds six files. `product.md`, `tech.md` and `structure.md` go into every
session: scope, the 60-second judge path, the originality rules, the stack, commands, budgets,
test conventions and folder ownership. `shaders.md` loads for files in `src/render/`, `look.md`
for styling work, and `submission.md` by hand before submitting.

## Hooks

`.kiro/hooks/` holds three files with eight hooks, all run when Kiro's agent saves a matching
file:

- `shader-smoke.json`: when a shader is saved, run the headless render smoke test and map any
  console error back to its shader line.
- `spec-readme.json`: when a `requirements.md` is saved, created or deleted, run
  `node scripts/readme-features.mjs` to refresh the README feature list.
- `property-tests.json`: four hooks that run `npx vitest run` on `src/terrain/`, `src/scene/`,
  `src/objects/` or `src/materials/` when a file there is saved.

In session 8 the README feature list was regenerated about 0.2 seconds after Kiro saved
`sample-gallery/requirements.md`. The session could not run commands and its transcript shows
no README edit, so the `spec-readme` hook is the most likely cause; transcripts do not log
hook runs, so this is inferred. Outside Kiro, Claude Code ran the same hook commands by hand.

## MCP

`.kiro/settings/mcp.json` configures the Chrome DevTools MCP server so Kiro can open the app,
read shader errors from the console, capture renders and check for outside requests. It
auto-approves only read and navigation tools. The server has never run:
`chrome-devtools-mcp@1.14.0` needs Node 20.19.0 or newer and the machine has 20.12.1. Session
19 stopped at startup, and session 20 recorded the requirement in `tech.md`.

## Property-based testing

Six properties from the specs' acceptance criteria, each named by its id in the test titles
and checked with fast-check:

| Id | Property | Spec | Test file |
| --- | --- | --- | --- |
| P1 | A scene saved to a link and loaded back is the same scene | export | `src/scene/serialize.test.ts` |
| P2 | The same seed and preset give the same heightmap | terrain | `src/terrain/generate.test.ts` |
| P3 | No brush stroke pushes a height outside 0 to 1 | terrain | `src/terrain/brush.test.ts` |
| P4 | Material blend weights sum to 1 at every height and slope | materials | `src/materials/blend.test.ts` |
| P5 | A scene's objects survive the link round trip, in order | objects | `src/scene/serialize.test.ts` |
| P6 | The shape pass is a no-op at neutral and keeps heights in 0 to 1 | terrain-shaping | `src/terrain/shape.test.ts`, `src/terrain/generate.test.ts` |

In session 3, Kiro found P1 to P4, traced each to its requirement and ran the suites: 119
passed and 2 failed, both in the Dunes generator, which was being changed at the time.
Session 5 reran it after that change was committed: 126 passed, 0 failed.

## A prompt that worked

Session 18 (Nov 30), quoted from `KIRO_LOG.md`:

> "for each finding id … decide whether it is fixed in the current code, citing the file and
> line or the test that proves it. Fix every finding that is still open … append a section
> 'Status on Nov 30' … with one line per finding"

Kiro checked all 17 findings from the gallery and terrain-shaping review against the code and
tests, found 13 already fixed and cited the file, line or test for each, investigated the
main-thread stall (N1) and left it open, and passed the three documentation findings to
session 20. The table is in `docs/reviews/feature-verification/gallery-and-shaping.md`. The
prompt worked because it gave a decision rule and demanded evidence for each answer.

## Where Kiro went wrong, and how steering fixed it

**Session 2.** Asked to map every task in `.kiro/specs/terrain/tasks.md` to the code, Kiro
reported: "No full round-trip test: live sculpting → `buildHeightmap` reproduces the same
map." That test exists in `src/app/sculptSync.test.ts`, outside the `src/terrain/` folder the
prompt pointed it at.

**Session 6.** Kiro fixed this in steering: it added a "Where tests live" table to
`.kiro/steering/tech.md`, mapping all 18 test files and `scripts/e2e.mjs` to their specs.

**Session 7.** The session 2 prompt, unchanged. Kiro cited `src/app/sculptSync.test.ts` and
found no unmet must-have. It made one new, smaller slip: it named `src/app/framing.ts`, which
does not exist (`PRESET_VIEWS` is in `src/app/presetViews.ts`).

A fix in steering reaches every later session that loads the file; a reworded prompt fixes one.

## Vibe coding

In Kiro, without a spec: session 20 refreshed the README, the architecture doc, the steering
and the screenshot. Session 21 wrote the loading placeholder in `index.html` (the cairn mark,
the wordmark and "Loading the studio…" on the studio's dark background, with no network
requests) in one edit, steered by `look.md`, and checked it with the smoke test. The look
development of the interface and the shaders was done by Claude Code, steered by the same
`look.md`.
