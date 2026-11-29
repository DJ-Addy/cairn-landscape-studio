import { memo, useCallback, useState } from 'react';
import {
  CLOUD_ALTITUDE_MAX,
  CLOUD_ALTITUDE_MIN,
  CLOUD_COVERAGE_MAX,
  CLOUD_COVERAGE_MIN,
  FOG_DENSITY_MAX,
  FOG_DENSITY_MIN,
  FOG_HEIGHT_MAX,
  FOG_HEIGHT_MIN,
  HAZE_MAX,
  HAZE_MIN,
} from '../scene/constants';
import type { SkyPresetId, SunState } from '../scene/types';
import { onRadioGroupKeyDown, PagedSlab, Readout, Slider, type SlabPage } from './controls';
import { azimuthToBearing, compassPoint, compassPointName } from './domeMath';
import { formatBearing, formatDegrees, formatPercent } from './format';
import { SkyDome } from './SkyDome';
import { overheadSky } from './swatch';
import type { AtmospherePatch, SkyModel } from './types';

/** The Sky & light pages: the sun on its dome, and the air (haze, clouds, ground fog). */
export type SkyPage = 'sun' | 'air';

interface Props {
  model: SkyModel;
  onSun: (sun: SunState) => void;
  /** A sun drag (or key press on the dome) ended. */
  onSunCommit?: () => void;
  onPreset: (id: SkyPresetId) => void;
  onHaze: (haze: number) => void;
  /** A haze drag (or key press) ended. */
  onHazeCommit?: () => void;
  onAtmosphere: (patch: AtmospherePatch) => void;
  /** A drag (or key press) on a cloud or fog slider ended. */
  onAtmosphereCommit?: () => void;
  /** The page shown first. */
  initialPage?: SkyPage;
}

export const SkyPanel = memo(function SkyPanel({
  model,
  onSun,
  onSunCommit,
  onPreset,
  onHaze,
  onHazeCommit,
  onAtmosphere,
  onAtmosphereCommit,
  initialPage = 'sun',
}: Props) {
  const [page, setPage] = useState<SkyPage>(initialPage);
  const current = model.presets.find((p) => p.id === model.preset);
  // The scene stores an azimuth; people read a compass bearing, the same one the dome's letters use.
  const bearing = azimuthToBearing(model.sun.azimuth);
  // Stable callbacks: this panel re-renders on every camera frame (the dome follows the view),
  // and a new callback would make the memoized sliders repaint on every frame of an orbit.
  const onClouds = useCallback((coverage: number) => onAtmosphere({ clouds: { coverage } }), [onAtmosphere]);
  const onCloudHeight = useCallback((altitude: number) => onAtmosphere({ clouds: { altitude } }), [onAtmosphere]);
  const onFog = useCallback((density: number) => onAtmosphere({ fog: { density } }), [onAtmosphere]);
  const onFogHeight = useCallback((height: number) => onAtmosphere({ fog: { height } }), [onAtmosphere]);
  const { clouds, fog } = model.atmosphere;

  const pages: SlabPage<SkyPage>[] = [
    {
      id: 'sun',
      label: 'Sun',
      testId: 'sky-tab-sun',
      hint: 'Sun page: drag the light across the sky dome.',
      content: (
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
      ),
    },
    {
      id: 'air',
      label: 'Air',
      testId: 'sky-tab-air',
      hint: 'Air page: haze, the cloud deck and ground fog.',
      content: (
        <div className="air">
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
          <Slider
            label="Clouds"
            icon="cloud"
            min={CLOUD_COVERAGE_MIN}
            max={CLOUD_COVERAGE_MAX}
            step={0.01}
            value={clouds.coverage}
            onChange={onClouds}
            onCommit={onAtmosphereCommit}
            format={formatPercent}
            hint="Clouds: from a clear sky, through this sky's own deck in the middle, to full overcast."
            testId="clouds"
          />
          <Slider
            label="Cloud height"
            icon="cloudHeight"
            min={CLOUD_ALTITUDE_MIN}
            max={CLOUD_ALTITUDE_MAX}
            step={0.01}
            value={clouds.altitude}
            onChange={onCloudHeight}
            onCommit={onAtmosphereCommit}
            format={formatPercent}
            hint="Cloud height: a low deck brings big clouds close overhead; a high one leaves small, far ones."
            testId="cloud-height"
          />
          <Slider
            label="Fog"
            icon="fog"
            min={FOG_DENSITY_MIN}
            max={FOG_DENSITY_MAX}
            step={0.01}
            value={fog.density}
            onChange={onFog}
            onCommit={onAtmosphereCommit}
            format={formatPercent}
            hint="Fog: ground fog that pools in the valleys and over the water. None at 0%."
            testId="fog"
          />
          <Slider
            label="Fog height"
            icon="fogHeight"
            min={FOG_HEIGHT_MIN}
            max={FOG_HEIGHT_MAX}
            step={0.01}
            value={fog.height}
            onChange={onFogHeight}
            onCommit={onAtmosphereCommit}
            format={formatPercent}
            hint="Fog height: how high the fog reaches, as a share of the tallest a peak can be (the low Dunes top out under 20%). Peaks above it stay clear."
            testId="fog-height"
          />
        </div>
      ),
    },
  ];

  return (
    <PagedSlab title="Sky & light" icon="sky" pages={pages} page={page} onPage={setPage}>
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
              data-hint={`${p.label} sky: sets the sky colours and moves the sun, haze, clouds and fog to suit. Fine-tune them on the Sun and Air pages.`}
              onClick={() => onPreset(p.id)}
            >
              <span className="tile__dome" style={{ background: p.swatch }} aria-hidden="true" />
              <span className="tile__label">{p.label}</span>
            </button>
          );
        })}
      </div>
    </PagedSlab>
  );
});
