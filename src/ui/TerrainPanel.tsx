import { memo, type CSSProperties } from 'react';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import type { TerrainPresetId } from '../scene/types';
import { Readout, Slab } from './controls';
import { formatSeed } from './format';
import { Icon } from './icons';
import type { TerrainModel } from './types';

interface Props {
  model: TerrainModel;
  onPreset: (id: TerrainPresetId) => void;
  onRandomize: () => void;
}

export const TerrainPanel = memo(function TerrainPanel({ model, onPreset, onRandomize }: Props) {
  const current = model.presets.find((p) => p.id === model.preset);
  return (
    <Slab title="Terrain" icon="terrain" aside={<span className="slab__note">{current?.label}</span>}>
      <div className="tiles tiles--terrain" role="group" aria-label="Terrain presets">
        {model.presets.map((p) => {
          const active = p.id === model.preset;
          const style = p.thumbnail ? ({ backgroundImage: `url(${p.thumbnail})` } as CSSProperties) : undefined;
          return (
            <button
              key={p.id}
              type="button"
              className={active ? 'tile tile--relief is-active' : 'tile tile--relief'}
              aria-pressed={active}
              data-testid={`terrain-preset-${p.id}`}
              data-hint={`${p.label}: ${p.description} Picking a preset starts a fresh terrain at this seed and frames the view to suit it.`}
              onClick={() => onPreset(p.id)}
            >
              <span className={p.thumbnail ? 'tile__img' : 'tile__img is-pending'} style={style} aria-hidden="true" />
              <span className="tile__caption">{p.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className="tile tile--relief tile--dice"
          data-testid="randomize"
          data-hint="Randomize: roll a new seed for the current preset. Clears sculpting; Undo brings it back."
          onClick={onRandomize}
        >
          <span className="tile__dice" aria-hidden="true">
            <Icon name="dice" size={26} />
          </span>
          <span className="tile__caption">Randomize</span>
        </button>
      </div>
      <Readout className="readout--terrain">
        <abbr title="Seed">seed</abbr>
        <span className="readout__main" aria-label={`Seed ${model.seed}`}>
          {formatSeed(model.seed)}
        </span>
        <span className="readout__sub">
          {HEIGHTMAP_SIZE} × {HEIGHTMAP_SIZE}
        </span>
      </Readout>
    </Slab>
  );
});
