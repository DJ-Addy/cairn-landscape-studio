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
  toast: ToastModel | null; linkFallback: string | null; previewMs: number | null;
}
interface StudioActions {
  onTerrainPreset; onRandomize; onTool; onBrushRadius; onBrushStrength;
  onSun; onSunCommit?; onSkyPreset; onHaze; onMaterial; onWaterToggle; onWaterLevel;
  onOrbit; onResetView; onPreviewScale; onRender; onCancelRender; onDownload; onCopyLink;
  onBackToEdit; onUndo; onRedo; onDismissLinkFallback;
}
```

`RenderStatus` is `idle`, `rendering` (stage, progress, samples, target, elapsed) or `result` (size, samples, elapsed), mirroring `RenderProgress` and `RenderResult` from the renderer.

### Store (`src/scene/store.ts`)

`getScene`, `subscribe`, `useScene`, `useSceneSelector`, `updateScene(recipe, { history, coalesceKey })`, `setScene`, `undo`, `redo`, `useHistory`, `initialScene`. Consecutive updates with the same `coalesceKey` within 800 ms merge into one undo entry (slider and sun drags). A new edit after an undo clears the redo stack.

### Layout

- **Desktop studio** (≥ 768 px wide, fine pointer): a title bar with the Cairn mark, undo and redo; the viewport in the centre; a tool rail (orbit, raise, lower, smooth, brush size and strength); side panels for Terrain (preset tiles with relief thumbnails, Randomize), Sky (dome, preset tiles, haze), Material (spheres) and Water (switch, level); a render bar with the Render button, progress, Cancel, Download PNG and Copy link; a status strip with preview frame time and preview scale. The arrangement is Cairn's own.
- **Phone viewer** (narrow viewport or coarse pointer): the viewport full-width, one-finger orbit, and a bottom bar with Render, Download PNG and Copy link; a one-line note that editing needs a larger screen.

### Input

- **Pointer.** Left drag: orbit with the Orbit tool, sculpt with a sculpt tool. Right drag or Alt-drag: orbit with any tool (the context menu is suppressed over the viewport). Wheel: zoom by scaling distance, with `preventDefault` so the page does not scroll. Touch: one-finger orbit in the viewer. While a drag is active the preview loop draws every frame.
- **Keyboard.** `1` to `4` tools, `[` and `]` brush size, `R` render, `Esc` cancel, `Ctrl+Z` undo, `Ctrl+Shift+Z` or `Ctrl+Y` redo. A single `keydown` listener on `window` ignores events whose target is an editable element.

### Terrain sync

Keep one live `Float32Array`. When `terrain.seed` or `terrain.preset` change, or the stroke list changes in any way other than appending the stroke just drawn (undo, redo, loading a link), rebuild with `buildHeightmap` and `setHeightmap`. While sculpting, patch with `applyDab` and `updateHeightmap`; on pointer up, append the stroke with one `updateScene` and mark it as already applied so it is not rebuilt.

### Render flow

Render → `startFinalRender({ onProgress })`; progress maps into `RenderStatus`; Cancel or `Esc` → `job.cancel()`; on `done` with a result the view shows Download PNG (`toBlob()` → `cairn-<seed>.png`) and Copy link; Back → `showPreview()`.

## Data Models

The shell adds no persistent data. Session-only UI state (active tool, brush radius and strength, preview scale, render status, toast, link fallback) lives in the app layer, not in the `Scene`, so it never enters undo history or share links.

## Error Handling

- No WebGL2 or a renderer constructor error: render a full-window message panel in the studio style with the error text and suggestions; `window.__cairn = { ready: false, error }`.
- Context lost: stop the loop, cancel any job, show a reload message.
- Unreadable share link: open the default scene and show a toast.
- Clipboard refused: show the link in a selectable field (`linkFallback`).
- Every async action (render, download, copy) catches its own errors and reports them in a toast instead of an unhandled rejection, because the smoke test fails on console errors.

## Testing Strategy

| Check | Where | What |
| --- | --- | --- |
| Store history | `src/scene/store.test.ts` | One undo entry per coalesced drag, redo cleared after a new edit, undo restores the exact scene |
| Component gallery | `npm run smoke -- --page ui-lab.html --out shots/ui-lab.png` | Every component renders with mock data; no console errors; screenshot reviewed against `look.md` |
| App boot | `npm run smoke -- --out shots/app.png` | `__cairn.ready`, a lit default scene, no console errors |
| Phone viewer | `npm run smoke -- --width 390 --height 844 --out shots/phone.png` | Viewer layout, scene visible, Render reachable |
| No dead controls | manual pass over every control, then the 60-second path on the deployed site | Every control changes something; the path takes under 60 s |
| Originality | text search of `src/`, `index.html`, `public/` and `dist/` | The inspiring program's name does not appear in shipped files |
