import { memo } from 'react';
import { HAZE_MAX, HAZE_MIN } from '../scene/constants';
import type { SkyPresetId, SunState } from '../scene/types';
import { onRadioGroupKeyDown, Readout, Slab, Slider } from './controls';
import { azimuthToBearing, compassPoint, compassPointName } from './domeMath';
import { formatBearing, formatDegrees, formatPercent } from './format';
import { SkyDome } from './SkyDome';
import { overheadSky } from './swatch';
import type { SkyModel } from './types';

interface Props {
  model: SkyModel;
  onSun: (sun: SunState) => void;
  /** A sun drag (or key press on the dome) ended. */
  onSunCommit?: () => void;
  onPreset: (id: SkyPresetId) => void;
  onHaze: (haze: number) => void;
  /** A haze drag (or key press) ended. */
  onHazeCommit?: () => void;
}

export const SkyPanel = memo(function SkyPanel({ model, onSun, onSunCommit, onPreset, onHaze, onHazeCommit }: Props) {
  const current = model.presets.find((p) => p.id === model.preset);
  // The scene stores an azimuth; people read a compass bearing, the same one the dome's letters use.
  const bearing = azimuthToBearing(model.sun.azimuth);
  return (
    <Slab title="Sky & light" icon="sky" aside={<span className="slab__note">{current?.label}</span>}>
      <div className="dome-wrap">
        <SkyDome
          sun={model.sun}
          cameraYaw={model.cameraYaw}
          swatch={overheadSky(current?.swatch ?? '#28374d')}
          onSun={onSun}
          onCommit={onSunCommit}
        />
        <Readout className="readout--sun" testId="sun-readout">
          <span>
            <abbr title={`Sun bearing: ${compassPointName(bearing)}`}>{compassPoint(bearing)}</abbr> {formatBearing(bearing)}
          </span>
          <span className="readout__dot" aria-hidden="true" />
          <span>
            <abbr title="Elevation above the horizon">el</abbr> {formatDegrees(model.sun.elevation)}
          </span>
        </Readout>
      </div>
      <div className="tiles tiles--4" role="radiogroup" aria-label="Sky presets" onKeyDown={onRadioGroupKeyDown}>
        {model.presets.map((p) => {
          const active = p.id === model.preset;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              className={active ? 'tile tile--sky is-active' : 'tile tile--sky'}
              data-testid={`sky-preset-${p.id}`}
              data-hint={`${p.label} sky: sets the sky colours and moves the sun and haze to suit. Fine-tune with the dome.`}
              onClick={() => onPreset(p.id)}
            >
              <span className="tile__dome" style={{ background: p.swatch }} aria-hidden="true" />
              <span className="tile__label">{p.label}</span>
            </button>
          );
        })}
      </div>
      <Slider
        label="Haze"
        icon="haze"
        min={HAZE_MIN}
        max={HAZE_MAX}
        step={0.01}
        value={model.haze}
        onChange={onHaze}
        onCommit={onHazeCommit}
        format={formatPercent}
        hint="Haze: how much the air softens and tints distant terrain."
        testId="haze"
      />
    </Slab>
  );
});
