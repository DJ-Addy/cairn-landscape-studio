---
inclusion: always
---

# Tech: stack, commands, tests, budgets, hosting

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Language | TypeScript 5.7, `strict` | No `any` unless unavoidable, and then with a comment saying why |
| App | React 19 + Vite 6 | Static output, `base: './'` so the build works under any path |
| Graphics | WebGL2, one fragment shader | Heightfield ray marcher; see `shaders.md` |
| Terrain data | `Float32Array` heightmap, 256 x 256 | Edited on the CPU, uploaded to the GPU in patches |
| Share links | `fflate` deflate + base64url in `#scene=` | The only runtime dependency besides React |
| Tests | Vitest 3 + fast-check 4 | Property-based tests for P1 to P4 |
| Smoke test | `playwright-core` driving the installed Chrome or Edge | Real GPU, no bundled browser download |

Node 20 or newer, npm 10. Do not add runtime dependencies without a reason written in the
spec's design.md; the bundle budget is tight.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies (CI uses `npm ci`) |
| `npm run dev` | Vite dev server: `/` (the app), `/render-test.html` (renderer look-dev, add `#final` for a small final render), `/ui-lab.html` (component gallery with mock data) |
| `npm test` | Run every unit and property test once (`vitest run`) |
| `npx vitest run src/terrain` | Run one folder's tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Type-check, then build the production app into `dist/` (only `index.html` ships) |
| `npm run preview` | Serve `dist/` locally |
| `npm run smoke -- --page <path> --out shots/<name>.png` | Start Vite, open the page in headless Chrome on the real GPU, wait for `window.__cairn.ready`, fail on console errors (shader compile errors land there), save a screenshot. Extra flags: `--eval "<js>"`, `--width`, `--height` |
| `node scripts/readme-features.mjs` | Regenerate the README feature list from `.kiro/specs/*/requirements.md` |

`shots/` is git-ignored: put screenshots and throwaway scripts there, never in `src/`.

Pass smoke-test pages without a leading slash (`--page render-test.html`,
`--page "render-test.html#final"`): Git Bash on Windows rewrites arguments that start with `/`
into Windows paths (`/render-test.html` becomes `C:/Program Files/Git/render-test.html`). The
script accepts both forms; only the slash-free one works in every shell.

## Page contract

Every page (`index.html`, `render-test.html`, `ui-lab.html`) sets
`window.__cairn = { ready: true, ... }` once it has drawn its first frame, or
`{ ready: false, error }` when it cannot (no WebGL2, shader failure). The smoke test and the
browser MCP server both wait on this flag.

## Browser MCP server

`.kiro/settings/mcp.json` registers the Chrome DevTools MCP server (an isolated, temporary
Chrome profile). Start `npm run dev`, then use it to open `http://localhost:5173/` (or
`/render-test.html`, `/ui-lab.html`), read shader errors with `list_console_messages`, capture
renders with `take_screenshot`, and confirm there are no external requests with
`list_network_requests`. For a quick pass or fail without a dev server, prefer
`npm run smoke`.

## Testing conventions

- Test files sit next to the module they test: `src/**/<module>.test.ts`. Vitest runs in the
  `node` environment, so unit tests never touch the DOM or WebGL. GPU behaviour is covered by
  the smoke test and screenshots, not by unit tests.
- Property tests use fast-check: `fc.assert(fc.property(arbitraries, (...) => { ... }))`.
  Put the property id first in the test name, e.g.
  `it('P2: same seed and preset give the same heightmap', ...)`, so a failure traces straight
  back to the spec criterion.
- The four PRD properties, their specs and their files:

| Id | Property | Spec | Test file |
| --- | --- | --- | --- |
| P1 | Saving a scene to a link and loading it back gives the same scene | export, R2 | `src/scene/serialize.test.ts` |
| P2 | The same seed and preset always produce the same heightmap | terrain, R4 | `src/terrain/generate.test.ts` |
| P3 | No brush stroke pushes a height outside 0 to 1 | terrain, R7 | `src/terrain/brush.test.ts` |
| P4 | Material blend weights sum to 1 at every height and slope | materials, R2 | `src/materials/blend.test.ts` |

- When a property fails, fast-check prints the seed and a shrunk counterexample. Fix the code,
  not the property. Then add the counterexample as a plain example test so it stays fixed.
- Keep `npm test` under about 20 s: tune `numRuns` for expensive properties (a full 256²
  generation per run) instead of skipping them.
- Determinism matters across browsers, because a phone rebuilds the terrain from the seed in a
  share link. Terrain generation uses only exactly-rounded operations (`+ - * /`, `Math.sqrt`,
  `Math.floor`, `Math.imul`, integer ops): no `Math.sin`, `Math.exp`, `Math.pow` or
  `Math.random` inside generation. `randomSeed()` is the only place `Math.random` may appear.

## Performance budgets

| What | Budget | How it is checked |
| --- | --- | --- |
| Live preview | 30 fps or better on an integrated GPU at the default preview scale | `getStats().previewMs` under 33 ms, read with `--eval` in the smoke test |
| Final render | 1280 x 720 with shadows, haze and reflections, coarse to fine, under 20 s | `RenderResult.elapsedMs` from `/render-test.html#final` at full size |
| Terrain generation | Under 50 ms for 256² | Timed in a unit test or a `vite-node` script |
| Brush dab and patch upload | Well under 4 ms | Timed on `render-test.html` |
| Production bundle | Under 400 kB of JS gzipped | `npm run build` output |
| Network | No external requests at runtime: no CDNs, no web fonts, no analytics | Browser MCP `list_network_requests` on the built app |

The target machine class is a mid-range laptop with an integrated GPU (the dev machine has an
AMD Radeon integrated GPU). Measure there, not on a discrete card.

## Scene model rules

- `src/scene/types.ts` holds the `Scene` type; `constants.ts` the ranges; `math.ts` the shared
  camera, sun and texel maths. These three files are the contract between modules: change them
  only in a backwards-compatible way.
- A `Scene` is an immutable JSON value. Never mutate one in place; build a new object.
- `normalizeScene` never throws: it fills gaps from `DEFAULT_SCENE`, clamps, wraps angles and
  snaps quantized fields. Anything loaded from outside (a link, a pasted object) goes through it.
- Share link: JSON, deflated with fflate, base64url-encoded, in the URL hash as `#scene=...`.
  Nothing about a scene is ever sent to a server.

## Hosting and deploy

- GitHub Pages via `.github/workflows/deploy.yml`: on push to `main` (or a manual run) it runs
  `npm ci`, `npm test`, `npm run build` and deploys `dist/`. Cloudflare Pages also works
  unchanged because the build is relocatable.
- No backend, no accounts, no environment secrets. The app must work in a private window with
  nothing cached.

## Code quality

- Small focused modules with a short header comment that says what the module is for.
- Comments explain why, not what.
- Pure functions for terrain, materials and serialization; side effects live in `src/app`.
