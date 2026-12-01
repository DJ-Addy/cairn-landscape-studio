# Demo video script

**Length:** about 2:42 (the rule is under 3:00). The voiceover is written at about 150 words a
minute, so each line fits its slot.
**Picture:** 1920 × 1080, desktop Chrome, the app full-window.
**Audio:** voiceover only, or music you made yourself. No licensed or copyrighted music.
**Trademarks:** the only products on screen are the browser and Kiro. Do not show the
interface, logo or name of the program that inspired Cairn; the voiceover calls it "a
late-nineties landscape program". Do not show other sites or apps (no GitHub pages, no code
editor): open repo files in the browser as `file://` tabs, or in Kiro.

## Script

| Time | On screen | Voiceover |
| --- | --- | --- |
| 0:00–0:11 | The live URL in a new Chrome profile: the default mountain scene in the preview, the samples strip open above it with six thumbnails. | "A late-nineties landscape program let you build a mountain, set a sky and watch it render pass by pass. This is Cairn: that loop, in a browser." |
| 0:11–0:20 | Click the Mesa terrain preset; the terrain and camera change. Click Randomize; the terrain reshapes. | "Pick a terrain preset, or randomize for a new one." |
| 0:20–0:32 | Raise brush: drag two or three strokes into a ridge. Lower brush: drag a valley. The preview follows each stroke. | "Sculpt it by hand: raise a ridge, lower a valley. The preview follows every stroke." |
| 0:32–0:45 | Click the Storm sky preset; clouds and fog roll in. Drag the sun on the sky dome to a low angle; shadows and light change. | "Pick a sky. Storm brings its own clouds and fog. Drag the sun across the dome to place it." |
| 0:45–0:55 | Click the Basalt swatch. Drag the Water slab's Level slider from 20% to about 30%; the valleys flood. | "Pick a material, and raise the water to flood the valleys." |
| 0:55–1:20 | Press R. The frame fills in coarse blocks, then finer ones, then full resolution, then sharpens as samples add up. Hold on the finished 1280 × 720 frame. | "Press Render. The frame resolves from coarse blocks to full 1280 by 720 in a few seconds. It is a ray marcher in one WebGL shader: shadows, haze, water reflections. The preview uses the same shader, so what you see is what you get." |
| 1:20–1:28 | Click Download PNG; the browser's download indicator and the "Downloading cairn-….png" message show. Click Copy link. | "Download the PNG, or copy a link." |
| 1:28–1:45 | Open a new private window, paste the link: the same scene and camera load. Press R there too. | "The link holds the whole scene: terrain, sky, objects and camera. Open it anywhere and it is the same scene. Nothing goes to a server." |
| 1:45–1:57 | Back in the first window, click Moon Spires in the samples strip; the scene loads. | "Six ready-made scenes sit in the gallery. One click opens any of them as a starting point." |
| 1:57–2:09 | Click Objects on the left rack, then Sphere; a sphere appears on the land, selected. Drag it to a hillside; its shadow falls on the terrain in the preview. | "Add objects: spheres, cubes, rings, cairns, in chrome or glass. They cast shadows and show in the water." |
| 2:09–2:19 | Click Land on the rack, then the Sculpt slab's Shape tab. Drag Erosion up; gullies cut into the slopes. | "Shape the land with erosion, terraces and roughness. The same settings always give the same terrain." |
| 2:19–2:42 | In browser tabs: the `.kiro` folder, `.kiro/specs/sample-gallery/requirements.md` (a few acceptance criteria), then `docs/kiro-sessions/08-gallery-spec.txt` scrolling, then the Nov 28 entry in `KIRO_LOG.md`. | "I built Cairn with two agents. Kiro wrote four of the ten specs, fixed its own blind spot through steering, and wrote a check that runs against the live site. Claude Code wrote most of the code. Every Kiro session is in the repo." |

## Shot list

| Shot | Action | Notes |
| --- | --- | --- |
| A | Open https://dj-addy.github.io/cairn-landscape-studio/ in a new Chrome profile (or after clearing the site's data) | The samples strip shows only on a first visit. Wait for the first lit frame. Window 1440 × 900 or larger. |
| B | Click Mesa, then Randomize | |
| C | Raise: drag a ridge. Lower: drag a valley | Slow enough to see the preview follow. |
| D | Click Storm; drag the sun on the dome to a low angle | |
| E | Click Basalt; drag the Water slab's Level slider to about 30% | The readout shows a percentage. |
| F | Press R | Record the whole coarse-to-fine sequence without a cut. It is the centrepiece. |
| G | Click Download PNG, then Copy link | Chrome shows its download indicator, not a save dialog. |
| H | New private window; paste the link; press R | Show both windows side by side if the screen allows. |
| I | First window: click Moon Spires in the strip | Do not click Samples: the strip is already open, and the button would hide it. |
| J | Click Objects; click Sphere; drag it onto a hillside | The shadow shows in the live preview; no render needed. |
| K | Click Land; click Shape in the Sculpt slab; drag Erosion | The Shape tab is hidden while the Objects page is showing. |
| L | Browser tabs: the `.kiro` folder, then `.kiro/specs/sample-gallery/requirements.md`, `docs/kiro-sessions/08-gallery-spec.txt`, `KIRO_LOG.md` | Crop or zoom so the address bar's local path is not readable. These shots do not need the app, so record them on their own and cut them in at 2:19. |

## Recording notes

- Record at 1920 × 1080; scaling down is fine, scaling up is not.
- Use desktop Chrome. The phone layout is a viewer and does not show the editing rack.
- After shot F, let the render finish completely before moving on.
- Use a private window for shot H so the scene comes from the link alone.
- Trim dead time between clicks rather than speeding up the render.

## YouTube title and description

**Title:** Cairn: a browser landscape studio, built with Kiro and Claude Code (Kiroween 2026)

**Description:**

Cairn brings the late-1990s landscape loop to the browser. Shape a terrain, set a sky, pick a
material, and watch a ray-marched 1280 × 720 render resolve pass by pass. No install, no login.

Built for Kiroween 2026 (Resurrection category) with Kiro and Claude Code (Anthropic's coding
agent). Kiro wrote four of the ten specs and some of the code; Claude Code wrote most of the
code and tests. The README and KIRO_LOG.md say who did what.

Live demo: https://dj-addy.github.io/cairn-landscape-studio/
Source: https://github.com/DJ-Addy/cairn-landscape-studio

Inspired by a landscape program from the late 1990s. Original code and artwork; nothing taken
from the original.
