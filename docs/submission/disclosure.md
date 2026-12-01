# Pre-existing code and other tools

## Pre-existing code

No code written before the hackathon is used, apart from the open-source packages listed
below. Everything in the repository was written from Nov 27, 2026 onward.

## Other tools

**Claude Code** (Anthropic's coding agent) wrote the first version of the application code,
its tests and scripts, and the first `.kiro` specs, steering, hooks and MCP config (commits
`a745b83` and `49e9269`, Nov 28). Kiro later added the brush-dab timing test in
`src/terrain/brush.test.ts` and `scripts/deployed-check.mjs`.

Kiro's monthly usage limit was reached on Nov 28. While it was in force, Claude Code review
agents reviewed Kiro's four new specs, Claude Code revised three of them (commit `86d81ae`,
Nov 29), and Claude Code built the four stretch features (atmosphere, primitive objects,
sample gallery, terrain shaping) from them. The limit reset on Nov 30 and Kiro was used again
from session 17; in sessions 21 and 22 it wrote shipped code (two shaped gallery samples, the
loading placeholder and the brush-dab test, commit `fd393b3`) and the live-site check (commit
`ec280f8`). The limit was reached again on Dec 1, in session 23, while Kiro was drafting the
submission texts; Claude Code fact-checked and corrected them.

Claude Code also wrote the review reports in `docs/reviews/` and the build records,
`KIRO_LOG.md` (the day-by-day account, citing the raw Kiro transcripts in
`docs/kiro-sessions/`) and `KIRO_TOOLS.md` (each build step, the Kiro feature that would own
it, and what actually ran). Commits whose subject starts with "Kiro:" hold Kiro's session
output together with Claude Code's log entries for those sessions; Claude Code committed them,
which is why they also carry a Claude Code co-author line.

## Third-party assets and packages

- Fonts: Saira and Michroma, SIL Open Font License 1.1, bundled from the `@fontsource` npm
  packages.
- In the app: React and React DOM, and fflate (link compression), all MIT.
- For building and testing: Vite, TypeScript, Vitest, fast-check and playwright-core.

No icons, textures, presets, sample scenes or screenshots were copied from any other software.
