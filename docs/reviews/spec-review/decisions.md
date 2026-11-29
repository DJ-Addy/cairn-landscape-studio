# Cross-spec decisions for the parity features

These decisions settle the conflicts listed in `cross-spec.md` so the four new specs
(atmosphere, objects, sample-gallery, terrain-shaping) can be revised consistently. They were
taken on Nov 28, 2026 by the builder's coding assistant (Claude Code) while orchestrating the
work; the builder can overrule any of them.

1. **Order and cut line.** Implement atmosphere, then objects, then sample-gallery, then
   terrain-shaping. The PRD feature freeze (end of Dec 1) still holds: whatever is not done and
   verified by then is cut, terrain-shaping first. Each spec must leave the app working, tested
   and deployable after every task.

2. **Scene model and links.** Each new block (`sky.atmosphere`, `objects`, `terrain.shape`) is
   a required field of the in-memory `Scene` and present in `DEFAULT_SCENE`, with neutral
   defaults. `normalizeScene` fills it when an old link lacks it. `encodeScene` leaves a block
   out of the payload when it equals its default, so default-valued scenes, every link already
   shared and `GOLDEN_PAYLOAD` keep their current encoding and length. `LINK_DICTIONARY` stays
   frozen. P1 holds because decoding fills the omitted defaults back in. The task that adds a
   field also updates every Scene literal it breaks (tests, `render-test`, the UI lab) in the
   same task.

3. **Neutral defaults.** With every new control at its default, every existing scene and link
   must render exactly as it does today. In particular cloud coverage is relative to the sky
   preset's own deck (neutral = the preset's current look), never a multiplier that defaults to
   zero.

4. **Layout.** The racks cannot grow. Introduce one reusable way to hold more controls, such as
   tabs or collapsible sections inside a rack, the first time a spec needs it (atmosphere), and
   reuse it in objects and terrain-shaping. The core flow (terrain presets, sculpt tools, sky
   presets, sun dome, material, water, Render) stays visible without scrolling at 1280 x 630, and
   the existing e2e layout checks keep passing. The labels and arrangement must be original, not
   the inspiring program's.

5. **Shared test infrastructure.** The task that adds a scene field also extends
   `src/scene/scene.arb.ts` (arbitraries and `sceneProblems`), so P1, idempotence and the other
   properties exercise non-default values. `render-test.html` gains hash options for every new
   field so smoke screenshots and budget measurements can be made. Any `StudioModel` or
   `StudioActions` change updates the UI lab in the same task.

6. **Shader.** One shader for preview and final, as today. Objects are culled once per ray
   (bounding-sphere test before the march), not per step, and are shaded in the existing
   `uSlots` loop with a surface-kind flag. Atmosphere effects are applied where objects and
   water also receive them. Each shader task reports preview fps (`#bench`), the 1280 x 720
   final time and the shader compile time, against the budgets in `tech.md`, including the 3 s
   first-lit-frame budget.

7. **Input ownership.** In the Orbit tool a drag always orbits. Clicking and dragging objects
   happens only while the Objects tab (or an object tool) is active. Escape cancels a render
   first, then clears an object selection, then closes the gallery.

8. **Gallery.** Samples are built from `DEFAULT_SCENE` with overrides (not full literals), so new
   fields cannot break them, and they are revised to showcase atmosphere and objects once those
   exist. Thumbnails must show the sky, water and material, not only the heightfield, within the
   first-lit-frame budget.
