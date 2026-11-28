import { memo } from 'react';
import { WATER_LEVEL_MAX, WATER_LEVEL_MIN } from '../scene/constants';
import { Rocker, Slab, Slider } from './controls';
import { formatPercent } from './format';
import type { WaterModel } from './types';

interface Props {
  model: WaterModel;
  onToggle: (enabled: boolean) => void;
  onLevel: (level: number) => void;
  /** A level drag (or key press) ended. */
  onLevelCommit?: () => void;
}

export const WaterPanel = memo(function WaterPanel({ model, onToggle, onLevel, onLevelCommit }: Props) {
  return (
    <Slab title="Water" icon="water" lit={model.enabled} className="slab--water">
      <div className="water-row">
        <Rocker
          on={model.enabled}
          onChange={onToggle}
          label="Water plane"
          testId="water-toggle"
          hint="Water: switch a reflective water plane on or off."
        />
      </div>
      <Slider
        label="Level"
        icon="water"
        tone="cyan"
        min={WATER_LEVEL_MIN}
        max={WATER_LEVEL_MAX}
        step={0.005}
        value={Math.min(WATER_LEVEL_MAX, Math.max(WATER_LEVEL_MIN, model.level))}
        onChange={onLevel}
        onCommit={onLevelCommit}
        format={formatPercent}
        hint="Water level: how high the water rises, as a share of the tallest peak. Moving it turns water on; the camera rises with it."
        testId="water-level"
      />
    </Slab>
  );
});
