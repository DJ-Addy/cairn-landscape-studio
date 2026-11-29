import { memo } from 'react';
import { BRUSH_RADIUS_MAX, BRUSH_RADIUS_MIN, BRUSH_STRENGTH_MAX, BRUSH_STRENGTH_MIN } from '../scene/constants';
import { Keycap, Slab, Slider, SocketButton } from './controls';
import { formatPercent } from './format';
import type { IconName } from './icons';
import { TOOLS, type SculptModel, type Tool } from './types';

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
  id?: string;
  /** Kept in the layout but not shown (the Objects page is showing). */
  hidden?: boolean;
}

export const SculptPanel = memo(function SculptPanel({ model, strokeCount, onTool, onRadius, onStrength, id, hidden }: Props) {
  return (
    <Slab
      title="Sculpt"
      icon="sculpt"
      className="slab--sculpt"
      id={id}
      hidden={hidden}
      aside={
        strokeCount > 0 ? (
          <span className="slab__note">
            {strokeCount} {strokeCount === 1 ? 'stroke' : 'strokes'}
          </span>
        ) : (
          <Keycap>1–4</Keycap>
        )
      }
    >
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
    </Slab>
  );
});
