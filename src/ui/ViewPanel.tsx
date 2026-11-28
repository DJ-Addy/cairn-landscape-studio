import { memo } from 'react';
import { GelButton, Slab } from './controls';
import { formatDegrees } from './format';
import { Trackball } from './Trackball';
import { PREVIEW_SCALES, type PreviewScale, type ViewModel } from './types';

interface Props {
  model: ViewModel;
  onOrbit: (dYaw: number, dPitch: number) => void;
  onReset: () => void;
  onPreviewScale: (scale: PreviewScale) => void;
}

export const ViewPanel = memo(function ViewPanel({ model, onOrbit, onReset, onPreviewScale }: Props) {
  return (
    <Slab title="View" icon="eye">
      <div className="view-row">
        <div className="trackball-socket">
          <Trackball yaw={model.yaw} pitch={model.pitch} onOrbit={onOrbit} />
        </div>
        <div className="view-col">
          <div className="view-stats" aria-label="Camera">
            <span>
              <span className="view-stats__k">turn</span> {formatDegrees(model.yaw)}
            </span>
            <span>
              <span className="view-stats__k">tilt</span> {formatDegrees(model.pitch)}
            </span>
          </div>
          <div className="view-controls">
            <GelButton
              shape="round"
              size="sm"
              icon="recentre"
              testId="reset-view"
              aria-label="Reset view"
              hint="Reset view: return the camera to the framing for this terrain preset."
              onClick={onReset}
            />
            <label className="select" data-hint="Preview quality: the live preview's resolution while you work. Lower is smoother on slow graphics; it sharpens once the view rests.">
              <span className="engraved engraved--label">Preview</span>
              <select
                data-testid="preview-scale"
                value={String(model.previewScale)}
                onChange={(e) => onPreviewScale(Number(e.currentTarget.value) as PreviewScale)}
              >
                {PREVIEW_SCALES.map((s) => (
                  <option key={s} value={String(s)}>
                    {Math.round(s * 100)}%
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>
    </Slab>
  );
});
