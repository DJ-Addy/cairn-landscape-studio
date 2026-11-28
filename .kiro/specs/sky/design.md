# Design: Sky and light

## Overview

The sky is data plus one control. `src/sky/presets.ts` holds a table of four atmospheres with both UI fields (label, swatch) and shader parameters. The scene stores only `SkyState` (`preset`, `sun`, `haze`); the renderer looks the preset up and turns it into uniforms. The sky dome control in `src/ui` maps pointer positions to `SunState` and back, drawn heading-up from the camera so the dome and the preview agree.

## Architecture

```mermaid
flowchart LR
  D["Sky dome control<br/>(src/ui)"] -- "onSun(sun)" --> A["src/app"]
  S["Sky preset tiles<br/>(src/ui)"] -- "onSkyPreset(id)" --> A
  Z["Haze slider<br/>(src/ui)"] -- "onHaze(h)" --> A
  A -- "updateScene(..., coalesceKey)" --> ST["Scene store<br/>sky: SkyState"]
  ST --> R["CairnRenderer.setScene"]
  P["SKY_PRESETS<br/>(src/sky/presets.ts)"] --> R
  P --> S
  R -- "uniforms: uSunDir, sky colours, haze" --> F["Fragment shader<br/>sky · sun · haze"]
```

## Components and Interfaces

```ts
// src/sky/presets.ts
export interface SkyPresetDef {
  id: SkyPresetId;
  label: string;
  swatch: string;                              // CSS background for a small dome tile
  suggested: { sun: SunState; haze: number };  // applied when the user picks the preset, composed for the default camera
  framed?: boolean;                             // the light sits inside the frame (blood moon): it sinks as the camera tilts down
  // shader parameters: zenith and horizon colours, sun colour and disc size,
  // ambient colour, haze colour (all linear RGB, see src/render/color.ts)
}
export const SKY_PRESETS: Record<SkyPresetId, SkyPresetDef>;
```

- **Preset table.** `clear` is the default daytime look used by `DEFAULT_SCENE`; `dusk`, `storm` and `bloodMoon` are the PRD presets. Colours are linear RGB, and swatches are derived from the same colours with `cssColor`, so a tile matches its render.
- **Sky dome control** (`src/ui`, presentational). Props: `sun`, `cameraYaw`, `onSun`, `onSunCommit`. Projection is azimuthal equidistant: radius `r = (90 - elevation) / 90 · R`, so the centre is the zenith and the rim the horizon; slightly negative elevations sit just outside the rim. The drawing is rotated so that up on the dome is the direction the camera faces. With the camera at `target + d · (sin yaw, …, cos yaw)`, the camera looks towards azimuth `yaw + 180°`: a sun at the top of the dome is in front of the camera (back light), at the bottom it is behind the camera (front light).
- **Interaction.** Pointer down anywhere on the dome jumps the sun there and starts a drag (pointer capture). Each move calls `onSun` with `history` coalesced under one key; pointer up calls `onSunCommit` to close the undo entry. Arrow keys nudge azimuth and elevation when the dome has focus.
- **Haze slider.** A shared slider component with a coalesced history key.
- **Shader.** Sky gradient by ray elevation between the zenith and horizon colours; sun or moon disc by angular distance to `uSunDir` with a soft glow; terrain lit by the sun colour times a shadow term plus the ambient colour; haze as distance- and height-dependent extinction towards the haze colour, scaled by `uHaze`. The same code runs in preview and final (see `.kiro/steering/shaders.md`).

## Data Models

```ts
interface SunState { azimuth: number; elevation: number } // degrees, az in [0, 360), el in [-4, 89]
interface SkyState { preset: SkyPresetId; sun: SunState; haze: number } // haze in [0, 1]
type SkyPresetId = 'clear' | 'dusk' | 'storm' | 'bloodMoon';
```

Picking a preset is a single scene update that sets `preset`, `sun` and `haze` at once, so one undo restores all three.

## Error Handling

- `normalizeScene` replaces an unknown preset with the default, wraps azimuth into [0, 360), clamps elevation and haze.
- Sun below the horizon: the disc is not drawn and direct light fades to zero smoothly near the horizon, so dawn and dusk have no hard pop and no division by a zero-length vector.
- Pointer positions outside the dome are clamped to the allowed elevation range instead of ignored, so a fast drag past the rim pins the sun on the horizon.

## Testing Strategy

| Test | File | What it checks |
| --- | --- | --- |
| Preset table | `src/sky/presets.test.ts` | Every `SkyPresetId` has a definition; suggested sun and haze are within range and already normalized; colours are finite |
| Dome mapping | `src/ui` or `src/sky` unit test | Pointer → sun → pointer round-trips within a pixel for several camera yaws; the top of the dome maps to azimuth `yaw + 180°` |
| Link round-trip | `src/scene/serialize.test.ts` (**P1**) | Sky state survives `encodeScene` / `decodeScene` exactly |
| Look | smoke test screenshots | `npm run smoke` screenshot of each preset; checked by eye for mood, disc, glow and haze, and for no console errors |
