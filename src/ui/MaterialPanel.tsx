import { memo } from 'react';
import type { MaterialId } from '../scene/types';
import { onRadioGroupKeyDown, Slab } from './controls';
import type { MaterialModel } from './types';

interface Props {
  model: MaterialModel;
  onMaterial: (id: MaterialId) => void;
}

export const MaterialPanel = memo(function MaterialPanel({ model, onMaterial }: Props) {
  const current = model.options.find((m) => m.id === model.id);
  return (
    <Slab title="Material" icon="sphere" aside={<span className="slab__note">{current?.label}</span>} className="slab--material">
      <div className="spheres" role="radiogroup" aria-label="Terrain material" onKeyDown={onRadioGroupKeyDown}>
        {model.options.map((m) => {
          const active = m.id === model.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              className={active ? 'sphere-btn is-active' : 'sphere-btn'}
              aria-label={m.label}
              data-testid={`material-${m.id}`}
              data-hint={`${m.label}: a terrain material that blends rock, soil and cover by height and slope.`}
              onClick={() => onMaterial(m.id)}
            >
              <span className="sphere-btn__plinth" aria-hidden="true" />
              <span className="sphere-btn__ball" style={{ background: m.swatch }} aria-hidden="true" />
              <span className="sphere-btn__label">{m.label}</span>
            </button>
          );
        })}
      </div>
    </Slab>
  );
});
