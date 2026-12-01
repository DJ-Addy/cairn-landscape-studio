/**
 * The sample gallery's strip (sample-gallery spec R3): six sample tiles in a recessed well at the
 * top of the stage, above the viewport's screen, with a close control. One click on a tile opens
 * that sample. Presentational: the samples, the open one and the actions come in as props.
 */
import { memo, useId, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { GelButton } from './controls';
import type { GallerySample } from './types';

interface Props {
  samples: readonly GallerySample[];
  /** The sample the open scene shows (apart from the camera), or null. */
  openedId: string | null;
  /** The Samples button: focus came from it when it opened the strip, and goes back to it. */
  returnFocusTo: RefObject<HTMLButtonElement | null>;
  onOpen: (id: string) => void;
  onDismiss: () => void;
}

export const GalleryStrip = memo(function GalleryStrip({ samples, openedId, returnFocusTo, onOpen, onDismiss }: Props) {
  const root = useRef<HTMLElement>(null);
  const base = useId();

  // Opened from the Samples button: the first tile takes the focus. Closing while the focus is
  // inside (Escape on a tile, the close control) hands it back to the button. At page load the
  // focus is nowhere in particular, so nothing moves (R3.10).
  useLayoutEffect(() => {
    const el = root.current;
    const button = returnFocusTo.current;
    if (el && button && document.activeElement === button) el.querySelector<HTMLElement>('.tile--sample')?.focus();
    return () => {
      if (el && el.contains(document.activeElement)) returnFocusTo.current?.focus();
    };
  }, [returnFocusTo]);

  return (
    <section id="samples-strip" ref={root} className="gallery-strip" data-testid="samples-strip" aria-label="Samples">
      <span className="gallery-strip__label engraved engraved--label" aria-hidden="true">
        Samples
      </span>
      <div className="gallery-strip__row">
        {samples.map((s) => {
          const current = s.id === openedId;
          const descId = `${base}${s.id}`;
          // Quoted: a data URL may hold parentheses (the lab's SVG stand-ins do).
          const style: CSSProperties = s.thumbnail ? { backgroundImage: `url("${s.thumbnail}")` } : { background: s.placeholder };
          return (
            <button
              key={s.id}
              type="button"
              className={current ? 'tile tile--sample is-active' : 'tile tile--sample'}
              data-testid={`sample-${s.id}`}
              data-thumb={s.thumbnail ? (s.thumbnailPartial ? 'partial' : 'ready') : 'pending'}
              data-hint={s.hint}
              aria-describedby={descId}
              aria-current={current ? 'true' : undefined}
              onClick={() => onOpen(s.id)}
            >
              <span className={s.thumbnail ? 'tile__img' : 'tile__img is-pending'} style={style} aria-hidden="true" />
              <span className="tile__caption">{s.name}</span>
            </button>
          );
        })}
      </div>
      {/* The tiles' accessible descriptions, outside the buttons so each is named by its sample alone.
          Hidden: aria-describedby still reads hidden text, and the region's reading order then holds
          only the six tiles and the close control, not the descriptions a second time. */}
      <div hidden>
        {samples.map((s) => (
          <span key={s.id} id={`${base}${s.id}`}>
            {s.description}
          </span>
        ))}
      </div>
      <GelButton
        shape="round"
        size="sm"
        icon="close"
        testId="samples-dismiss"
        aria-label="Hide samples"
        hint="Hide samples. The Samples button in the top bar brings them back."
        onClick={onDismiss}
      />
    </section>
  );
});
