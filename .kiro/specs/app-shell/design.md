# Design: App shell

## Overview

The shell is split in two layers. `src/ui/` holds presentational React components that render a `StudioModel` and call `StudioActions`; they never import the renderer, the store or the terrain module, which is what lets `ui-lab.html` show every component with mock data. `src/app/` is the wiring: it owns the scene store subscription, the one `CairnRenderer`, the live heightmap, the preview loop, pointer and keyboard input, and render jobs, and maps all of it into the view model.

## Architecture

```mermaid
flowchart TB
  subgraph app["src/app (wiring, side effects)"]
    BOOT["boot: initialScene() → store<br/>new CairnRenderer(canvas)<br/>buildHeightmap → setHeightmap<br/>first frame → __cairn.ready"]
    LOOP["preview loop<br/>requestAnimationFrame<br/>draw only when dirty"]
    SYNC["terrain sync<br/>rebuild vs. live patch"]
    INPUT["pointer + keyboard<br/>orbit · sculpt · shortcuts"]
    JOB["render job<br/>progress → view model"]
  end
  STORE["src/scene/store<br/>Scene + undo/redo"]
  R["CairnRenderer"]
  UI["src/ui components<br/>StudioModel in, StudioActions out"]

  STORE -- "useScene / subscribe" --> app
  app -- "StudioModel" --> UI
  UI -- "StudioActions" --> app
  app -- "updateScene / undo / redo" --> STORE
  app -- "setScene · setHeightmap · updateHeightmap · renderPreview · startFinalRender" --> R
```

## Components and Interfaces

### View model (`src/ui/types.ts`)

```ts
type Tool = 'orbit' | 'raise' | 'lower' | 'smooth';           // keys 1 to 4, in this order
interface StudioModel {
  terrain: TerrainModel; sculpt: SculptModel; sky: SkyModel; material: MaterialModel;
  water: WaterModel; view: ViewModel; history: HistoryModel; render: RenderStatus;
  toast: ToastModel | null;         // { id, text, tone?: 'ok' | 'info' }
  linkFallback: string | null; previewMs: number | null;
  frame?: FrameRect | null;         // the final frame's rect in the viewport, for the guides
}
interface StudioActions {
  onTerrainPreset; onRandomize; onTool; onBrushRadius; onBrushStrength;
  onSun; onSunCommit?; onSliderCommit?; onSkyPreset; onHaze; onMaterial; onWaterToggle; onWaterLevel;
  onOrbit; onResetView; onPreviewScale; onRender; onCancelRender; onDownload; onCopyLink;
  onBackToEdit; onUndo; onRedo; onDismissLinkFallback;
}
```

`RenderStatus` is `idle`, `rendering` (stage, progress, samples, target, elapsed) or `result` (size, samples, elapsed), mirroring `RenderProgress` and `RenderResult` from the renderer.

### Store (`src/scene/store.ts`)

`getScene`, `subscribe`, `useScene`, `useSceneSelector`, `updateScene(recipe, { history, coalesceKey, gesture })`, `setScene`, `endCoalesce`, `undo`, `redo`, `useHistory`, `initialScene`, `listenForSceneLinks`. Consecutive updates with the same `coalesceKey`, each within 800 ms of the last, merge into one undo entry until `endCoalesce()` closes the group; the UI calls it when a drag or slider gesture ends, so two separate sun drags are two undo steps. A gesture's updates also pass `gesture: true` (added by the objects spec's verification round, Nov 29): they merge with the open group of their key however long ago its last update came, so a slider or drag held still for a second is still one undo step; only `endCoalesce()`, another key or none, undo and redo close it. Camera moves are not undo steps: they use `history: 'skip'`, an update that changes only the camera never records history, and undo and redo restore everything but the camera, which keeps its live value. A new edit after an undo clears the redo stack.

### Layout

- **Desktop studio** (any viewport except the phone viewer's; three columns above 900 x 540 CSS px, below that the same editor stacked in one scrolling column with the 16:9 screen first, so a narrow or 200 %-zoomed desktop window keeps every control): a top bar with the Cairn wordmark, the scene title, Undo, Redo and Copy link; a left rack with Terrain (preset tiles with relief thumbnails, Randomize, the seed), Sculpt (Orbit, Raise, Lower and Smooth, brush size and strength), Material (spheres) and Water (switch, level); the bevelled screen in the centre with the live preview, the frame guides, the render progress chip with Cancel, and the result tray with Download PNG, Copy link and Back to editing; a right rack with Sky & Light (dome, compass readout, preset tiles, haze), View (trackball, turn and tilt readout, Reset view, Preview quality) and Render (the button and the render spec); and a hint strip along the bottom that explains whatever is under the pointer or focused, with the preview status (resolution share and fps) at its end. The arrangement is Cairn's own.
- **Height tiers** (three-column studio, `src/ui/styles/studio.css`): at 890, 760, 700, 620 and 600 px tall the panels tighten (smaller captions, terrain presets as captioned chips, a sky dome sized with the window, the seed readout hidden) so every control stays on screen without scrolling a panel down to 541 px tall; Render sits at the foot of the right rack, never sticky over another control; a fading chevron shows only while a rack actually overflows. From 1500 x 1000 the racks widen, and from 2200 x 1300 the racks, top bar and hint strip are zoomed 1.3x (never the screen).
- **Frame guides** (`src/ui/FrameGuides.tsx`, `src/ui/styles/frame.css`): in the idle phase the preview is dimmed outside the rect from `getFrameFit()`, with amber corner marks and a "1280 × 720" tag; the engine re-reads the rect on every resize. The render and the result fill exactly that rect, so the guides are hidden while they show.
- **Toasts** (`src/app/toasts.ts`, `useToast`): one at a time, bottom centre of the screen, clear of the chips and the result tray; an `info` tone for notices (an unreadable link, the sculpt cap).
- **Phone viewer** (coarse pointer and at most 940 px wide or 500 px tall, so phones in either orientation; `NARROW_QUERY` in src/ui/useMediaQuery.ts): the viewport full-width (in landscape, with the buttons in a column beside it), one-finger orbit and pinch zoom, and a bar with Render, Download PNG and Copy link; a one-line note: "Drag to orbit, pinch to zoom. Sculpting and editing need a wider screen: a desktop, or a tablet turned sideways." Download PNG is disabled, with "(render first)" in its name, until a render exists.
- **Fonts.** Saira and Michroma (SIL OFL 1.1) are bundled from `@fontsource/*` and served from the app's origin: the late-1990s engraved-hardware look needs a squared display face that no system stack provides, and bundling keeps the no-external-requests rule.

### Input

- **Pointer.** Left drag: orbit with the Orbit tool, sculpt with a sculpt tool. Right drag or Alt-drag: orbit with any tool (the context menu is suppressed over the viewport). Wheel: zoom by scaling distance, with `preventDefault` so the page does not scroll (a trackpad pinch arrives as Ctrl+wheel). Touch: one-finger orbit, two-finger pinch zoom. While a drag is active the preview loop draws every frame. Picking under the cursor uses `screenRay` with `getFrameFit().fovScale`, and a camera change marks the brush ring for a new pick, so the ring stays under a resting pointer.
- **Camera and history.** Orbit, wheel, keys, trackball and Reset view update the camera with `history: 'skip'`, and every camera or water change passes through `keepEyeAboveWater` in the same update. `startRender` first applies camera input from the same frame, so a wheel tick and `R` together still render. Slider and sun-dome gestures call `endCoalesce()` when they end (pointer up, `change`, key up, blur).
- **Keyboard.** `1` to `4` tools and `[` `]` brush size (editor only; `[` and `]` by the character typed, AltGr included, key repeat allowed), `R` render (also from a finished result), `Esc` does the first of: close the link box, cancel the render or leave the result, clear the selected object, hide the samples strip (`escapeTarget`; the last two since the objects and sample-gallery specs), `Delete` or `Backspace` (without Ctrl, Cmd, Alt or Shift, not held) remove the selected object on the Objects page (objects spec), `Ctrl+Z` or `Cmd+Z` undo, `Ctrl+Shift+Z`, `Cmd+Shift+Z` or `Ctrl+Y` redo. One `keydown` listener on `window` (`src/app/shortcuts.ts`, the pure `shortcutFor` and `keyBelongsToFocus`) leaves text fields every key and a focused `<select>` only the keys it uses. On the focused viewport, arrows orbit and `+` `-` zoom (Shift for larger steps).
- **Focus around a render.** When the result appears and focus was on Render, the viewport or nowhere, focus moves to Download PNG; when the result or render goes away with the focused button, focus returns to Render.

### Terrain sync

Keep one live `Float32Array`. When `terrain.seed`, `terrain.preset` or `terrain.shape` change, or the stroke list changes in any way other than appending the stroke just drawn (undo, redo, loading a link), rebuild with `buildHeightmap` and `setHeightmap` (which re-seats the objects). A change of the shape alone (`onlyShapeChanged`, terrain-shaping spec) waits for the next animation frame, so a Shape drag rebuilds at most once a frame; a render, a pointer press, `addObject` and the test hooks apply a pending one first. While sculpting, patch with `applyDab` and `updateHeightmap`; on pointer up, append the stroke with one `updateScene` and mark it as already applied so it is not rebuilt.

### Render flow

Render → `startFinalRender({ onProgress })`; progress maps into `RenderStatus`; Cancel or `Esc` → `job.cancel()`; on `done` with a result the view shows Download PNG (`toBlob()` → `cairn-<seed>.png`) and Copy link; Back → `showPreview()`.

### The sample gallery (sample-gallery spec, Nov 29)

The top bar's actions start with the Samples button (`samples-button`, latched while the strip
shows). The strip (`GalleryStrip`) is the first child of the stage, above the screen: six sample
tiles and a close control, shown on a first visit that did not arrive on a link and from the button
at any time; never in the phone viewer. Opening a sample clears the object selection and is one undo step. Escape does the first of:
the link fallback, the render, the object selection, the strip (`escapeTarget`). In the stacked
editor up to 900 px wide the top bar puts the scene readout on its own row, as it already did at
560 px and under, and up to 560 px the Samples pill shows its icon only. The details are in `.kiro/specs/sample-gallery/design.md`.

## Data Models

The shell adds no scene data. UI state (active tool, brush radius and strength, preview scale, render status, toast, link fallback) lives in the app layer, not in the `Scene`, so it never enters undo history or share links. Brush radius, brush strength and preview quality are remembered in this browser's `localStorage` (`src/app/prefs.ts`, key `cairn.prefs.v1`), with every access guarded so the app works the same in a private window.

## Error Handling

- No WebGL2 or a renderer constructor error: render a full-window message panel in the studio style with the error text and suggestions; `window.__cairn = { ready: false, error }`.
- Context lost: the renderer stops drawing; a render in progress ends and the shell returns to the preview, a finished result stays on screen; on restore the engine re-uploads the heightmap and draws again. No reload is needed.
- Unreadable share link: at boot, open the default scene, clear the hash and show a toast; pasted into an open tab, keep the scene and show a toast (`src/app/linkNotice.ts`).
- Sculpting past what a share link can carry: the stroke stops and a toast says to undo a stroke to sculpt more (`SCULPT_LIMIT_NOTICE`).
- Clipboard refused: show the link in a selectable field (`linkFallback`).
- Every async action (render, download, copy) catches its own errors and reports them in a toast instead of an unhandled rejection, because the smoke test fails on console errors.

## Testing Strategy

| Check | Where | What |
| --- | --- | --- |
| Store history | `src/scene/store.test.ts` | One undo entry per coalesced drag, a `gesture` held still is one entry, `endCoalesce` splits two drags, camera-only updates leave no entry, undo and redo keep the live camera, redo cleared after a new edit, at most 200 entries |
| App logic | `src/app/appLogic.test.ts`, `src/app/sculptSync.test.ts`, `src/app/framing.test.ts` | Shortcut mapping (AltGr, held keys), the water guard property, the Dunes look, live-sculpt replay and terrain sync, preset framing |
| Component gallery | `npm run smoke -- --page ui-lab.html --out shots/ui-lab.png` | Every component renders with mock data; no console errors; screenshot reviewed against `look.md` |
| App boot | `npm run smoke -- --out shots/app.png` | `__cairn.ready`, a lit default scene, no console errors |
| Phone viewer | `npm run e2e` (390 x 844 and 844 x 390 with touch emulation) | Viewer layout, shared scene visible, Render finishes, the render lands on the guides; the smoke test has no touch emulation, so `--width 390 --height 844` shows the stacked editor instead |
| Layouts | `npm run e2e` | At 1280 x 630 the water Level slider and the View controls are on screen and unobstructed with no panel scrolling; a 700 x 900 mouse window gets the stacked editor with every control reachable |
| Core flow | `npm run e2e` | The PRD flow end to end through the real interface, plus undo and the camera, two sun drags as two steps, `R` after choosing a Preview quality |
| No dead controls | a scripted pass that presses every visible control (desktop idle, rendering and result states, the link box, the phone viewer), then the 60-second path on the deployed site | Every control changes something; the path takes under 60 s |
| Originality | text search of `src/`, `index.html`, `public/` and `dist/` | The inspiring program's name does not appear in shipped files |
