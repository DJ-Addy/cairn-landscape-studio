import { memo, useCallback, useState } from 'react';
import {
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
  SHAPE_EROSION_MAX,
  SHAPE_EROSION_MIN,
  SHAPE_ROUGHNESS_MAX,
  SHAPE_ROUGHNESS_MIN,
  SHAPE_TERRACE_STRENGTH_MAX,
  SHAPE_TERRACE_STRENGTH_MIN,
  SHAPE_TERRACES_MAX,
  SHAPE_TERRACES_MIN,
} from '../scene/constants';
import type { TerrainShapeState } from '../scene/types';
import { PagedSlab, Slider, SocketButton, type SlabPage } from './controls';
import { formatCount, formatMultiplier, formatPercent } from './format';
import type { IconName } from './icons';
import { TOOLS, type SculptModel, type ShapePatch, type Tool } from './types';

/** The Sculpt slab's pages: the brush tools, and the shape of the whole terrain. */
export type SculptPage = 'brush' | 'shape';

const TOOL_INFO: Record<Tool, { icon: IconName; caption: string; hint: string }> = {
  orbit: {
    icon: 'orbit',
    caption: 'Orbit',
    hint: 'Orbit tool: drag the viewport to turn around the terrain, scroll to zoom.',
  },
  raise: {
    icon: 'raise',
    caption: 'Raise',
    hint: 'Raise brush: drag on the terrain to build it up. Right-drag or Alt-drag still orbits.',
  },
  lower: {
    icon: 'lower',
    caption: 'Lower',
    hint: 'Lower brush: drag on the terrain to dig it down. Right-drag or Alt-drag still orbits.',
  },
  smooth: {
    icon: 'smooth',
    caption: 'Smooth',
    hint: 'Smooth brush: drag to soften ridges and blend your edits. Right-drag or Alt-drag still orbits.',
  },
};

interface Props {
  model: SculptModel;
  strokeCount: number;
  onTool: (tool: Tool) => void;
  onRadius: (radius: number) => void;
  onStrength: (strength: number) => void;
  /** The terrain's shape (the Shape page). */
  shape: TerrainShapeState;
  onShape: (patch: ShapePatch) => void;
  /** A drag (or key press) on a Shape slider ended: closes its undo step. */
  onShapeCommit?: () => void;
  /** The page shown first (every visit opens on Brush, so the core flow's tools come first). */
  initialPage?: SculptPage;
  id?: string;
  /** Kept in the layout but not shown (the Objects page is showing). */
  hidden?: boolean;
}

export const SculptPanel = memo(function SculptPanel({
  model,
  strokeCount,
  onTool,
  onRadius,
  onStrength,
  shape,
  onShape,
  onShapeCommit,
  initialPage = 'brush',
  id,
  hidden,
}: Props) {
  const [page, setPage] = useState<SculptPage>(initialPage);
  // A tool picked while the Shape page shows (a tool key) brings the Brush page back, so the lit
  // tool is always in view; the tool key count also covers a key for the tool already lit.
  const [seen, setSeen] = useState({ tool: model.tool, toolKey: model.toolKey });
  if (seen.tool !== model.tool || seen.toolKey !== model.toolKey) {
    setSeen({ tool: model.tool, toolKey: model.toolKey });
    if (page !== 'brush') setPage('brush');
  }
  // Stable callbacks, so the memoized sliders do not repaint when unrelated props change.
  const onRoughness = useCallback((roughness: number) => onShape({ roughness }), [onShape]);
  const onErosion = useCallback((erosion: number) => onShape({ erosion }), [onShape]);
  const onTerraces = useCallback((terraces: number) => onShape({ terraces }), [onShape]);
  const onFlatten = useCallback((terraceStrength: number) => onShape({ terraceStrength }), [onShape]);

  const strokes = strokeCount > 0 ? ` ${strokeCount} ${strokeCount === 1 ? 'stroke' : 'strokes'} on this terrain.` : '';
  const pages: SlabPage<SculptPage>[] = [
    {
      id: 'brush',
      label: 'Brush',
      testId: 'sculpt-tab-brush',
      hint: `Brush page: sculpt tools (keys 1 to 4), brush size and strength.${strokes}`,
      content: (
        <div className="sculpt-brush">
          <div className="sockets" role="group" aria-label="Viewport tool">
            {TOOLS.map((t, i) => (
              <SocketButton
                key={t}
                icon={TOOL_INFO[t].icon}
                caption={TOOL_INFO[t].caption}
                hint={TOOL_INFO[t].hint}
                keyHint={String(i + 1)}
                pressed={model.tool === t}
                testId={`tool-${t}`}
                onClick={() => onTool(t)}
              />
            ))}
          </div>
          <Slider
            label="Brush size"
            icon="size"
            min={BRUSH_RADIUS_MIN}
            max={BRUSH_RADIUS_MAX}
            step={1}
            value={model.radius}
            onChange={onRadius}
            format={(v) => `${v} cells`}
            hint="Brush size: the radius of the brush in terrain cells. [ and ] change it from the keyboard."
            keyHint="[ ]"
            testId="brush-size"
          />
          <Slider
            label="Strength"
            icon="strength"
            min={BRUSH_STRENGTH_MIN}
            max={BRUSH_STRENGTH_MAX}
            step={0.01}
            value={model.strength}
            onChange={onStrength}
            format={formatPercent}
            hint="Strength: how much each pass of the brush raises, lowers or smooths."
            testId="brush-strength"
          />
        </div>
      ),
    },
    {
      id: 'shape',
      label: 'Shape',
      testId: 'sculpt-tab-shape',
      hint: 'Shape page: roughness, erosion and terraces for the whole terrain.',
      content: (
        <div className="sculpt-shape">
          <Slider
            label="Roughness"
            min={SHAPE_ROUGHNESS_MIN}
            max={SHAPE_ROUGHNESS_MAX}
            step={0.01}
            value={shape.roughness}
            onChange={onRoughness}
            onCommit={onShapeCommit}
            format={formatMultiplier}
            hint="Roughness: smooths or sharpens the terrain's fine detail. ×1.00 leaves the preset as designed."
            testId="shape-roughness"
          />
          <Slider
            label="Erosion"
            min={SHAPE_EROSION_MIN}
            max={SHAPE_EROSION_MAX}
            step={0.01}
            value={shape.erosion}
            onChange={onErosion}
            onCommit={onShapeCommit}
            format={formatPercent}
            hint="Erosion: carves gullies where water would run downhill and fills the hollows. 0% leaves the preset as designed."
            testId="shape-erosion"
          />
          <div className="slider-pair">
            <Slider
              label="Terraces"
              min={SHAPE_TERRACES_MIN}
              max={SHAPE_TERRACES_MAX}
              step={1}
              value={shape.terraces}
              onChange={onTerraces}
              onCommit={onShapeCommit}
              format={formatCount}
              hint="Terraces: cuts the land into flat benches with steep risers; one step leaves a single high bench and floods the rest. Off leaves the preset as designed."
              testId="shape-terraces"
            />
            <Slider
              label="Flatten"
              min={SHAPE_TERRACE_STRENGTH_MIN}
              max={SHAPE_TERRACE_STRENGTH_MAX}
              step={0.01}
              value={shape.terraceStrength}
              onChange={onFlatten}
              onCommit={onShapeCommit}
              format={formatPercent}
              hint="Flatten: how flat the terrace benches are; lower blends back towards the slopes. Needs Terraces."
              testId="shape-terrace-strength"
              disabled={shape.terraces === 0}
            />
          </div>
        </div>
      ),
    },
  ];

  return (
    <PagedSlab title="Sculpt" icon="sculpt" className="slab--sculpt" pages={pages} page={page} onPage={setPage} id={id} hidden={hidden} />
  );
});
