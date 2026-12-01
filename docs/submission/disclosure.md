# Pre-existing code and other tools disclosure

## Pre-existing code

No code from before the hackathon is used. Everything in the repository was written from
Nov 27, 2026 onward.

## Other tools

**Claude Code** (Anthropic's coding agent) wrote the first version of the application code,
all tests and scripts, and the initial `.kiro` specs, steering, hooks and MCP config. This
covers commits `a745b83` (Nov 28, 02:23) and `49e9269` (Nov 28, 05:47).

After Kiro's monthly usage limit was reached on Nov 28, Claude Code also implemented the four
parity features (atmosphere, primitive objects, sample gallery and terrain shaping) from the
specs Kiro had written, and revised three of those specs from an independent review (commit
`86d81ae`, Nov 29). Commits whose subject starts with "Kiro:" were committed by Claude Code
from Kiro's session output, which is why they also carry a Claude Code co-author line.

The full day-by-day account of what Kiro did and what Claude Code did is in `KIRO_LOG.md`.
`KIRO_TOOLS.md` maps every build step to the tool that ran it.

## Third-party assets

Fonts: Saira and Michroma, SIL Open Font License 1.1, bundled from the `@fontsource` npm
packages. No other third-party assets (no copied icons, textures, presets or screenshots from
any other software).

---

## Facts to check

| Claim | Source |
| --- | --- |
| Commit `a745b83`, Nov 28, 02:23 | `git log` |
| Commit `49e9269`, Nov 28, 05:47 | `git log` |
| Commit `86d81ae`, Nov 29 | `git log` |
| "No code from before the hackathon" | `KIRO_LOG.md` "Other tools and pre-existing code" |
| Fonts: Saira and Michroma, SIL OFL 1.1 | `KIRO_LOG.md` "Other tools and pre-existing code"; `README.md` "Credits"; `package.json` dependencies |
