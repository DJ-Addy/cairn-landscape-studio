# Demo video script — Cairn

**Target length:** 2:40 (hard cap 3:00)
**Resolution:** 1080p, 30 fps minimum
**Audio:** Voiceover only, or voiceover plus music the builder owns. No copyrighted music.
**Trademarks:** No third-party logos or trademarks on screen. Do not show the interface of the
program that inspired Cairn. Say "a landscape program from the late nineties" in the voiceover,
not the program's name. Kiro and "GitHub" may appear naturally on screen (the repo page).

---

## Script

| Time | On screen | Voiceover |
| --- | --- | --- |
| 0:00–0:10 | The Cairn studio at the live URL in a browser. The gallery strip is visible across the top with six scene thumbnails. The default mountain scene is in the preview. | "There was a landscape program from the late nineties that let you build a mountain, set a sky, pick a material, and watch the image resolve pass by pass. That loop is now in the browser. This is Cairn." |
| 0:10–0:20 | Click a terrain preset (e.g. Rust Plateau). The camera reframes. Click Randomize. The terrain reshapes. | "Pick a terrain preset, or randomize for a new one." |
| 0:20–0:35 | Switch to the Raise brush. Sculpt a ridge with two or three strokes, then Lower a valley. The preview follows every stroke. | "Sculpt it by hand — raise a ridge, lower a valley. Every stroke updates the preview in the same frame." |
| 0:35–0:50 | Click the Storm sky preset. The sky shifts to storm light. Drag the sun on the dome to a low side angle. The haze, clouds and shadows update. | "Pick a sky preset. Storm sets its own clouds and fog. Drag the sun across the dome to place it." |
| 0:50–1:00 | Click a material swatch (e.g. Basalt). The terrain colour updates instantly. Drag the Water Level slider up slightly to flood the valley floor. | "Pick a material. Raise the water to flood the valleys." |
| 1:00–1:20 | Press the Render button (or press R). The viewport fills with 16-pixel blocks, then 4-pixel blocks, then full resolution. The image sharpens as samples accumulate. The final 1280 × 720 frame fills the render area. | "Press Render. The image resolves from coarse blocks to full resolution — 1280 by 720 — in a few seconds. This is a WebGL2 ray marcher: shadows, haze, water reflections, all in one fragment shader. The same shader drives the live preview and the final frame, so they always agree." |
| 1:20–1:30 | Click Download PNG. A file saves. Click Copy link. | "Download the PNG, or copy a link." |
| 1:30–1:45 | Open a new private browser window. Paste the copied link. The same scene loads, same camera, same render. Run a render in the new window and show the two PNGs side by side, or show the same terrain and sky in both windows. | "Paste the link in a new private window. The whole scene — terrain, sky, objects, camera — is in the URL hash. Nothing leaves the browser." |
| 1:45–2:00 | Switch back to the main window. Open the sample gallery by clicking Samples. Click one of the six gallery tiles (e.g. Moon Spires). The scene loads. | "Six ready-made scenes are in the gallery. One click opens any of them as a starting point." |
| 2:00–2:10 | Show the Objects page: click the Objects tab on the left rack. Click Add. A sphere appears at the frame centre, selected. Drag it to a hillside. Run a short render. The sphere casts a shadow on the terrain. | "Objects — spheres, cubes, cairns and more — are signed-distance functions in the same shader. They cast and catch shadows, show in the water, fade into the haze." |
| 2:10–2:20 | Show the Shape page: click the Sculpt slab's Shape tab. Drag the Erosion slider. The terrain reshapes with branching gullies. | "The Shape page adds Erosion, Terraces and Roughness — deterministic passes that run before brush strokes, so the same settings always give the same terrain." |
| 2:20–2:40 | Switch to a file browser or the editor. Show the `.kiro/` folder open. Click into `.kiro/specs/sample-gallery/requirements.md` and show a few lines. Then open `docs/kiro-sessions/08-gallery-spec.txt` and scroll through Kiro's tool calls. Cut to the KIRO_LOG.md entry for Nov 28. | "The whole project was built with Kiro. Ten specs in `.kiro/specs/`, one per feature, with requirements in EARS form, a design and a task plan. Kiro wrote four of them in spec mode — the gallery spec is session 8, and the transcript is in the repo. When Kiro hit its usage limit, Claude Code built from the specs. When the limit lifted, Kiro triaged the findings, updated the docs, and wrote the last two gallery samples. The build log is in KIRO_LOG.md." |

---

## Shot list

| Shot | Action | Notes |
| --- | --- | --- |
| A | Open `https://dj-addy.github.io/cairn-landscape-studio/` in a fresh browser window | Use Chrome, 1440 × 900 or wider, 1080p capture. Wait for the first frame and the gallery strip. |
| B | Click the Rust Plateau terrain preset | Camera reframes automatically. |
| C | Click Randomize | Terrain reshapes. |
| D | Click Raise brush; drag a ridge; click Lower brush; drag a valley | Go slowly enough to see the preview update. |
| E | Click the Storm sky preset | Sky shifts. |
| F | Drag the sun on the dome to a low left angle | Dome updates live. |
| G | Click the Basalt material swatch | Terrain colour updates. |
| H | Drag Water Level up to roughly 0.3 | Valleys flood. |
| I | Press R (or click Render) | Record the full coarse-to-fine sequence. Do not cut during this. |
| J | Click Download PNG; show the file save dialog briefly | |
| K | Click Copy link | |
| L | Open a new private window; paste the link; wait for the scene; run a render | Show both windows if screen space allows. |
| M | Click Samples; click Moon Spires | Gallery strip visible. |
| N | Click the Objects tab; click Add; drag the object; run a short render | Show the shadow. |
| O | Click the Shape tab in the Sculpt slab; drag Erosion | Terrain reshapes in real time. |
| P | Switch to a file browser or VS Code; show `.kiro/specs/sample-gallery/requirements.md` | A few lines visible — the EARS acceptance criteria. |
| Q | Open `docs/kiro-sessions/08-gallery-spec.txt`; scroll at reading speed | Kiro's tool calls and final spec output visible. |
| R | Open `KIRO_LOG.md`; scroll to the Nov 28 entry | The day's sessions listed. |

---

## Recording notes

- Record at 1080p (1920 × 1080). Downscale is fine; upscale is not.
- Use desktop Chrome. Mobile layout is narrower and will not show the full rack.
- Do not play music licensed to a third party. Silence or original music only.
- Do not show the interface of the program that inspired Cairn. Do not say its name on the voiceover or on screen.
- After shot I (the render), wait for the render to fully resolve before moving to shot J. The pass-by-pass sequence is the centrepiece — give it time.
- For shot L, use a private / incognito window so it loads the scene fresh from the link, not from a cached state.
- Shots P–R can be recorded in a code editor or a file browser. Kiro IDE or VS Code both work.

---

## YouTube title and description

**Title:**

Cairn — a browser landscape studio built with Kiro (Kiroween 2026)

**Description:**

Cairn brings back the late-1990s landscape workflow in the browser. Shape a terrain, set a sky, pick a material, and watch a ray-marched render resolve pass by pass at 1280 × 720. No install, no login.

Built for Kiroween 2026 (Resurrection category) using Kiro. Ten specs in `.kiro/specs/`, steering, hooks and 325 unit tests. The build log is in KIRO_LOG.md.

Live demo: https://dj-addy.github.io/cairn-landscape-studio/
Source: https://github.com/DJ-Addy/cairn-landscape-studio

Inspired by a landscape program from the late 1990s. Original code and artwork; no assets from the original.

---

## Facts to check

| Claim | Source |
| --- | --- |
| "1280 by 720" render | `README.md`, `product.md` ("A 1280 x 720 render finishes in under 20 s") |
| "in a few seconds" render time | `.kiro/steering/tech.md` ("3.9–4.1 s with all 32 samples") |
| "Ten specs" | count of directories in `.kiro/specs/` |
| "four of them in spec mode — the gallery spec is session 8" | `KIRO_LOG.md` Nov 28, sessions 8–11 |
| "325 unit tests" | `KIRO_LOG.md` Nov 30, session 21 |
| "last two gallery samples" Kiro wrote | `KIRO_LOG.md` Nov 30, session 21 |
| Live demo URL | `README.md` |
| Repo URL | `README.md` |
