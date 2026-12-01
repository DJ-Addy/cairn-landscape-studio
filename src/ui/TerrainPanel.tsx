import { memo, type CSSProperties, type ReactNode } from 'react';
import { HEIGHTMAP_SIZE } from '../scene/constants';
import type { TerrainPresetId } from '../scene/types';
import { onRadioGroupKeyDown, Readout, Slab } from './controls';
import { formatSeed } from './format';
import { Icon } from './icons';
import type { TerrainModel } from './types';

interface Props {
  model: TerrainModel;
  onPreset: (id: TerrainPresetId) => void;
  onRandomize: () => void;
  /**
   * The left rack's Land | Objects switch, shown in the head in place of the preset's name
   * (which stays on its lit tile and in the top bar).
   */
  pageSwitch?: ReactNode;
  id?: string;
  /** Kept in the layout but not shown (the Objects page is showing). */
  hidden?: boolean;
}

export const TerrainPanel = memo(function TerrainPanel({ model, onPreset, onRandomize, pageSwitch, id, hidden }: Props) {
  const current = model.presets.find((p) => p.id === model.preset);
  return (
    <Slab
      title="Terrain"
      icon="terrain"
      aside={pageSwitch ?? <span className="slab__note">{current?.label}</span>}
      className={pageSwitch ? 'slab--terrain slab--switched' : 'slab--terrain'}
      id={id}
      hidden={hidden}
    >
      <div className="tiles tiles--terrain">
        {/* The presets are one choice (a radio group); display: contents (frame.css) keeps them in the tile grid beside Randomize. */}
        <div className="tiles__radios" role="radiogroup" aria-label="Terrain presets" onKeyDown={onRadioGroupKeyDown}>
          {model.presets.map((p) => {
            const active = p.id === model.preset;
            const style = p.thumbnail ? ({ backgroundImage: `url(${p.thumbnail})` } as CSSProperties) : undefined;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                className={active ? 'tile tile--relief is-active' : 'tile tile--relief'}
                data-testid={`terrain-preset-${p.id}`}
                data-hint={`${p.label}: ${p.description} ${p.note ?? 'Starts afresh at this seed, Shape reset; objects stay.'}`}
                onClick={() => onPreset(p.id)}
              >
                <span className={p.thumbnail ? 'tile__img' : 'tile__img is-pending'} style={style} aria-hidden="true" />
                <span className="tile__caption">{p.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="tile tile--relief tile--dice"
          data-testid="randomize"
          data-hint="Randomize: roll a new seed for the current preset. Clears sculpting, keeps Shape; objects stay. Undo brings it back."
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
