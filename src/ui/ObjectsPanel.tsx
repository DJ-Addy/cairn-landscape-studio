/**
 * The Objects slab (objects spec R6): the left rack's second page, in place of the Terrain and
 * Sculpt slabs. Six add sockets, a tray of chips for the placed objects (a radio group, scrolling
 * sideways when it fills), and for the selected object its finish, Size, Lift and Turn, with
 * Duplicate and Delete at the end of the tray. With nothing selected a one-line hint stands in
 * for those controls, never disabled ones. The head carries the rack's page switch and the count.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { OBJECT_LIFT_MAX, OBJECT_LIFT_MIN, OBJECT_SIZE_MAX, OBJECT_SIZE_MIN, WORLD_HALF } from '../scene/constants';
import type { ObjectKind, ObjectMaterialId } from '../scene/types';
import { GelButton, onRadioGroupKeyDown, Slab, Slider, SocketButton } from './controls';
import { formatDegrees } from './format';
import { Icon, type IconName } from './icons';
import type { ObjectsModel } from './types';

const KIND_ICON: Record<ObjectKind, IconName> = {
  sphere: 'shapeSphere',
  cube: 'shapeCube',
  cylinder: 'shapeCylinder',
  cone: 'shapeCone',
  torus: 'shapeRing',
  cairn: 'shapeCairn',
};

/** World units as a share of the tile's width, the unit Size and Lift read in. */
const TILE_WIDTH = 2 * WORLD_HALF;
const formatSize = (size: number) => `${((size / TILE_WIDTH) * 100).toFixed(1)}%`;
const formatLift = (lift: number) => {
  const pct = Math.abs((lift / TILE_WIDTH) * 100).toFixed(1);
  return pct === '0.0' ? '0.0%' : `${lift > 0 ? '+' : '−'}${pct}%`;
};

/** What a finish is, for its sphere's hint. */
const FINISH_HINT: Record<ObjectMaterialId, string> = {
  mirrorChrome: 'a mirror that shows the land, sky and water around it.',
  clearGlass: 'clear glass that bends the land seen through it.',
  gold: 'warm polished metal.',
  polishedStone: 'smooth grey stone with a faint sheen.',
  matteClay: 'dull terracotta, no shine.',
  checker: 'a light and dark checker on every face.',
};

interface Props {
  model: ObjectsModel;
  /** The left rack's Land | Objects switch, shown in this slab's head (R6.1). */
  pageSwitch?: ReactNode;
  /** The slab's id, for the switch's aria-controls. */
  id?: string;
  /** Kept in the layout but not shown (the Land page is showing). */
  hidden?: boolean;
  onAdd: (kind: ObjectKind) => void;
  onSelect: (index: number | null) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMaterial: (id: ObjectMaterialId) => void;
  onSize: (size: number) => void;
  onLift: (lift: number) => void;
  onTurn: (yaw: number) => void;
  /** A Size, Lift or Turn drag (or key press) ended: closes its undo step. */
  onSliderCommit?: () => void;
}

export const ObjectsPanel = memo(function ObjectsPanel({
  model,
  pageSwitch,
  id,
  hidden,
  onAdd,
  onSelect,
  onDuplicate,
  onDelete,
  onMaterial,
  onSize,
  onLift,
  onTurn,
  onSliderCommit,
}: Props) {
  const { objects, selected, kinds, materials, max } = model;
  const count = objects.length;
  const full = count >= max;
  const sel = selected !== null ? objects[selected] : undefined;
  const kindLabel = (k: ObjectKind) => kinds.find((o) => o.id === k)?.label ?? k;
  const finish = (m: ObjectMaterialId) => materials.find((o) => o.id === m);
  const turns = sel ? (kinds.find((o) => o.id === sel.kind)?.turns ?? true) || sel.material === 'checker' : false;
  const fullNote = `${max} of ${max} objects placed`;

  // The tray scrolls sideways once it fills: its edges fade where more chips wait, the wheel
  // scrolls it, and the selected chip is kept in view without scrolling anything around it.
  const tray = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const row = tray.current;
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    const left = row.scrollLeft > 1;
    const right = row.scrollLeft < max - 1;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);
  useEffect(() => {
    const row = tray.current;
    if (!row) return;
    const onWheel = (e: WheelEvent) => {
      const max = row.scrollWidth - row.clientWidth;
      if (max <= 0 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const next = Math.min(max, Math.max(0, row.scrollLeft + e.deltaY));
      if (next === row.scrollLeft) return; // at an end: the page may scroll instead
      e.preventDefault();
      row.scrollLeft = next;
    };
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    row.addEventListener('scroll', measure, { passive: true });
    row.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      row.removeEventListener('scroll', measure);
      row.removeEventListener('wheel', onWheel);
    };
  }, [measure]);
  useEffect(() => {
    const row = tray.current;
    const chip = selected === null ? null : row?.querySelector<HTMLElement>(`[data-index="${selected}"]`);
    if (row && chip) {
      const left = chip.offsetLeft - row.offsetLeft;
      if (left < row.scrollLeft) row.scrollLeft = left - 4;
      else if (left + chip.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left + chip.offsetWidth - row.clientWidth + 4;
    }
    measure();
  }, [selected, count, measure]);

  const pick = useCallback((i: number) => onSelect(i), [onSelect]);

  // Keyboard focus never drops back to the page when the control holding it goes away: Delete
  // (the button or the key) and Escape unmount the selected object's controls, and Duplicate is
  // disabled when it fills the scene. Focus then moves to the chip that takes the deleted
  // object's place (or the one that was selected, or the selected copy), or with no objects left
  // to the first Add socket. `rest` is the chip that is the tray's tab stop while none is selected.
  const lastFocus = useRef<HTMLElement | null>(null);
  const prevSelected = useRef<number | null>(selected);
  const [rest, setRest] = useState(0);
  useEffect(() => {
    const root = tray.current?.closest('section');
    if (!root) return;
    const onIn = (e: FocusEvent) => {
      lastFocus.current = e.target instanceof HTMLElement ? e.target : null;
    };
    const onOut = (e: FocusEvent) => {
      const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      const from = e.target;
      if (to && !root.contains(to)) lastFocus.current = null;
      // Focus sent nowhere on purpose (a click on the page) leaves the control in place; one that
      // was removed with the focus on it has left the document by now, and is handled below.
      else if (!to) queueMicrotask(() => {
        if (lastFocus.current === from && from instanceof HTMLElement && from.isConnected && !(from as HTMLButtonElement).disabled) {
          lastFocus.current = null;
        }
      });
    };
    root.addEventListener('focusin', onIn);
    root.addEventListener('focusout', onOut);
    return () => {
      root.removeEventListener('focusin', onIn);
      root.removeEventListener('focusout', onOut);
    };
  }, []);
  useLayoutEffect(() => {
    const was = prevSelected.current;
    prevSelected.current = selected;
    const last = lastFocus.current;
    if (!last) return;
    const active = document.activeElement;
    const gone = !last.isConnected || (last as HTMLButtonElement).disabled === true;
    const lost = !active || active === document.body || active === last;
    if (!gone || !lost) return;
    const index = selected ?? (was !== null && count > 0 ? Math.min(was, count - 1) : -1);
    const chip = index >= 0 ? tray.current?.querySelector<HTMLElement>(`[data-index="${index}"]`) : null;
    const root = tray.current?.closest('section');
    const target = chip ?? root?.querySelector<HTMLElement>('[data-testid^="object-add-"]:not([disabled])') ?? null;
    if (selected === null && index >= 0) setRest(index);
    target?.focus({ preventScroll: true });
  }, [selected, count, full]);

  const heading = (
    <>
      <span className="sr-only">{`Objects: ${count} of ${max} placed`}</span>
      <span className="slab__count" aria-hidden="true" data-testid="object-count">
        {count}
        <span className="slab__count-of">/{max}</span>
      </span>
    </>
  );

  return (
    <Slab
      title="Objects"
      heading={heading}
      icon="objects"
      aside={pageSwitch}
      lit={count > 0}
      id={id}
      hidden={hidden}
      className={sel ? 'slab--objects has-selection' : 'slab--objects'}
    >
      <div className={full ? 'obj-adds is-full' : 'obj-adds'} role="group" aria-label="Add an object">
        {kinds.map((k) => (
          <SocketButton
            key={k.id}
            icon={KIND_ICON[k.id]}
            caption={k.label}
            testId={`object-add-${k.id}`}
            disabled={full}
            hint={
              full
                ? `${fullNote}: delete one to add another.`
                : `Add a ${k.label.toLowerCase()} where the centre of the frame meets the land. Then drag it in the viewport, or set it up below.`
            }
            onClick={() => onAdd(k.id)}
          />
        ))}
        {full && (
          <p className="obj-adds__full" role="status">
            {fullNote}
          </p>
        )}
      </div>

      <div className="obj-tray">
        <div className="obj-well">
          <div
            ref={tray}
            className={['obj-chips', edges.left ? 'fade-left' : '', edges.right ? 'fade-right' : ''].filter(Boolean).join(' ')}
            role="radiogroup"
            aria-label="Placed objects"
            data-hint="Placed objects: pick one to edit it. Arrow keys move between them."
            onKeyDown={onRadioGroupKeyDown}
          >
            {objects.map((o, i) => {
              const active = i === selected;
              const f = finish(o.material);
              return (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`${kindLabel(o.kind)} ${i + 1}, ${f?.label ?? o.material}`}
                  tabIndex={active || (selected === null && i === Math.min(rest, count - 1)) ? 0 : -1}
                  className={active ? 'obj-chip is-active' : 'obj-chip'}
                  data-index={i}
                  data-testid={`object-chip-${i}`}
                  data-hint={`${kindLabel(o.kind)} ${i + 1}, ${f?.label ?? ''}: select it to change its finish, size, lift and turn.`}
                  onClick={() => pick(i)}
                >
                  <Icon name={KIND_ICON[o.kind]} size={15} />
                  <span className="obj-chip__dot" style={{ background: f?.swatch }} aria-hidden="true" />
                </button>
              );
            })}
            {count === 0 && <span className="obj-chips__empty">No objects yet</span>}
          </div>
        </div>
        {sel && (
          <div className="obj-tray__actions">
            <GelButton
              shape="round"
              size="sm"
              icon="duplicate"
              testId="object-duplicate"
              disabled={full}
              aria-label="Duplicate"
              hint={full ? `${fullNote}: delete one to add another.` : 'Duplicate: a copy of this object, a little to one side.'}
              onClick={onDuplicate}
            />
            <GelButton
              shape="round"
              size="sm"
              icon="remove"
              testId="object-delete"
              aria-label="Delete"
              hint="Delete this object (Delete or Backspace). Undo brings it back."
              keyHint="Del"
              onClick={onDelete}
            />
          </div>
        )}
      </div>

      {sel ? (
        <div className="obj-edit">
          <div className="obj-finish">
            <div className="slider__top obj-finish__top">
              <span className="engraved engraved--label">
                <Icon name="sphere" size={13} />
                Finish
              </span>
              <span className="slider__value obj-finish__name" aria-hidden="true">
                {finish(sel.material)?.label}
              </span>
            </div>
            <div className="spheres spheres--objects" role="radiogroup" aria-label="Finish" onKeyDown={onRadioGroupKeyDown}>
              {materials.map((m) => {
                const active = m.id === sel.material;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={m.label}
                    tabIndex={active ? 0 : -1}
                    className={active ? 'sphere-btn sphere-btn--object is-active' : 'sphere-btn sphere-btn--object'}
                    data-testid={`object-material-${m.id}`}
                    data-hint={`${m.label}: ${FINISH_HINT[m.id]}`}
                    onClick={() => onMaterial(m.id)}
                  >
                    <span className="sphere-btn__plinth" aria-hidden="true" />
                    <span className="sphere-btn__ball" style={{ background: m.swatch }} aria-hidden="true" />
                    {/* Shown where the rack has room for a second row (studio.css); the LCD above names it otherwise. */}
                    <span className="sphere-btn__label" aria-hidden="true">
                      {m.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="obj-sliders">
            <Slider
              label="Size"
              icon="size"
              min={OBJECT_SIZE_MIN}
              max={OBJECT_SIZE_MAX}
              step={0.001}
              value={sel.size}
              onChange={onSize}
              onCommit={onSliderCommit}
              format={formatSize}
              hint="Size: how big the object is, as a share of the land's width."
              testId="object-size"
            />
            <Slider
              label="Lift"
              icon="lift"
              min={OBJECT_LIFT_MIN}
              max={OBJECT_LIFT_MAX}
              step={0.001}
              value={sel.lift}
              onChange={onLift}
              onCommit={onSliderCommit}
              format={formatLift}
              hint="Lift: raise the object off the land, or sink it in below 0, in the same units as Size."
              testId="object-lift"
            />
            {turns && (
              <Slider
                label="Turn"
                icon="turn"
                min={0}
                max={359}
                step={1}
                value={sel.yaw}
                onChange={onTurn}
                onCommit={onSliderCommit}
                format={formatDegrees}
                hint="Turn: spin the object about its upright axis."
                testId="object-turn"
              />
            )}
          </div>
        </div>
      ) : (
        <p className="obj-hint" data-testid="object-hint">
          {count === 0
            ? 'Add an object: it lands where the centre of the frame meets the land.'
            : 'Add an object, or click one in the viewport to edit it.'}
        </p>
      )}
    </Slab>
  );
});
