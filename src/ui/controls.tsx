/**
 * Tactile building blocks: indicator beads, glossy gel buttons, recessed sliders,
 * the rocker switch, LCD readouts, keycaps, the engraved panel slab, its page switch
 * (SlabPager) and its paged variant (PagedSlab).
 */
import {
  memo,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Icon, type IconName } from './icons';
import { STACKED_QUERY, useMediaQuery } from './useMediaQuery';

export type Tone = 'amber' | 'cyan';

export function Bead({ on, tone = 'amber', pulse = false }: { on: boolean; tone?: Tone; pulse?: boolean }) {
  const cls = ['bead', `bead--${tone}`, on ? 'is-on' : '', pulse ? 'is-pulsing' : ''].filter(Boolean).join(' ');
  return <span className={cls} aria-hidden="true" />;
}

export function Keycap({ children }: { children: ReactNode }) {
  return <kbd className="keycap">{children}</kbd>;
}

interface GelButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  shape?: 'round' | 'pill';
  size?: 'sm' | 'md' | 'lg';
  tone?: 'graphite' | 'amber';
  icon?: IconName;
  label?: string;
  /** Shown in the hint strip while the pointer or focus is on the button. */
  hint?: string;
  keyHint?: string;
  /** Renders as a latching toggle (aria-pressed) when defined. */
  pressed?: boolean;
  testId?: string;
  /** React 19 passes ref as a prop; the spread below hands it to the button (focus moves). */
  ref?: Ref<HTMLButtonElement>;
}

export function GelButton({
  shape = 'pill',
  size = 'md',
  tone = 'graphite',
  icon,
  label,
  hint,
  keyHint,
  pressed,
  testId,
  className,
  type = 'button',
  ...rest
}: GelButtonProps) {
  const cls = ['gel', `gel--${shape}`, `gel--${size}`, `gel--${tone}`, className].filter(Boolean).join(' ');
  return (
    <button
      type={type}
      className={cls}
      aria-pressed={pressed}
      aria-label={rest['aria-label'] ?? (label ? undefined : hint)}
      data-hint={hint}
      data-key={keyHint}
      data-testid={testId}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 15 : size === 'lg' ? 22 : 18} />}
      {label && <span className="gel__label">{label}</span>}
    </button>
  );
}

/** A round gel button sitting in a recessed socket, with an engraved caption underneath. */
export function SocketButton({
  icon,
  caption,
  pressed,
  hint,
  keyHint,
  testId,
  disabled,
  onClick,
}: {
  icon: IconName;
  caption: string;
  pressed?: boolean;
  hint: string;
  keyHint?: string;
  testId?: string;
  /** Dimmed and inert; the hint (on the socket, so it still shows on hover) should say why. */
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className={disabled ? 'socket is-disabled' : 'socket'} data-hint={hint} data-key={keyHint}>
      <span className="socket__well">
        <GelButton
          shape="round"
          icon={icon}
          pressed={pressed}
          aria-label={caption}
          testId={testId}
          disabled={disabled}
          onClick={onClick}
          hint={hint}
          keyHint={keyHint}
        />
      </span>
      <span className={pressed ? 'socket__caption is-active' : 'socket__caption'} aria-hidden="true">
        {caption}
      </span>
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** Fired when the drag or key press ends. */
  onCommit?: () => void;
  format: (value: number) => string;
  hint: string;
  keyHint?: string;
  testId?: string;
  tone?: Tone;
  icon?: IconName;
  disabled?: boolean;
}

/**
 * Memoized: a panel that re-renders on every camera frame (the Sky panel follows the view) must
 * not touch its sliders, or React re-applies the range input's attributes and the browser
 * repaints it on every frame of an orbit.
 */
export const Slider = memo(function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
  format,
  hint,
  keyHint,
  testId,
  tone = 'amber',
  icon,
  disabled,
}: SliderProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  /** True while a key is held on the slider: its key-up ends the gesture, not each step. */
  const keyHeld = useRef(false);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    // React's onChange is the native input event; the native change event fires once a
    // drag is released (or a step is taken from the keyboard), which is the gesture's end.
    const onNativeChange = () => {
      if (!keyHeld.current) commit.current?.();
    };
    el.addEventListener('change', onNativeChange);
    return () => el.removeEventListener('change', onNativeChange);
  }, []);
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const style = { '--fill': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties;
  return (
    <div className={`slider slider--${tone}`} data-hint={hint} data-key={keyHint}>
      <div className="slider__top">
        <label htmlFor={id} className="engraved engraved--label">
          {icon && <Icon name={icon} size={13} />}
          {label}
        </label>
        {/* The input already announces its value (aria-valuetext), so this one stays silent. */}
        <output htmlFor={id} className="slider__value" aria-hidden="true">
          {format(value)}
        </output>
      </div>
      <input
        ref={input}
        id={id}
        className="slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={style}
        data-testid={testId}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        onKeyDown={() => {
          keyHeld.current = true;
        }}
        onKeyUp={() => {
          keyHeld.current = false;
          onCommit?.();
        }}
        onPointerUp={onCommit}
        onBlur={() => {
          keyHeld.current = false;
          onCommit?.();
        }}
      />
    </div>
  );
});

/**
 * Keyboard for a group of role="radio" buttons (WAI-ARIA radio group): the arrow keys, Home
 * and End move to another option and pick it. Put it on the element with role="radiogroup";
 * give the checked radio tabIndex 0 and the others -1, so Tab enters and leaves the group once.
 */
export function onRadioGroupKeyDown(e: KeyboardEvent<HTMLElement>): void {
  onRovingKeyDown(e, 'radio');
}

/** The same keys for a role="tablist" (WAI-ARIA tabs with automatic activation). */
export function onTabListKeyDown(e: KeyboardEvent<HTMLElement>): void {
  onRovingKeyDown(e, 'tab');
}

function onRovingKeyDown(e: KeyboardEvent<HTMLElement>, role: 'radio' | 'tab'): void {
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(`[role="${role}"]`));
  const i = items.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
  const n = items.length;
  let next: number;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = n - 1;
  else return;
  e.preventDefault();
  items[next].focus();
  items[next].click();
}

export function Rocker({
  on,
  onChange,
  label,
  hint,
  testId,
  tone = 'cyan',
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  hint: string;
  testId?: string;
  tone?: Tone;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`rocker rocker--${tone}`}
      data-hint={hint}
      data-testid={testId}
      onClick={() => onChange(!on)}
    >
      <span className="rocker__track" aria-hidden="true">
        <span className="rocker__knob">
          <Bead on={on} tone={tone} />
        </span>
      </span>
      <span className="rocker__label">{label}</span>
      <span className="rocker__state" aria-hidden="true">
        {on ? 'On' : 'Off'}
      </span>
    </button>
  );
}

/** Recessed amber-on-black display, the studio's equivalent of a 90s LCD. */
export function Readout({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={className ? `readout ${className}` : 'readout'} data-testid={testId}>
      {children}
    </div>
  );
}

export function Slab({
  title,
  heading,
  icon,
  aside,
  children,
  className,
  lit = true,
  id: sectionId,
  hidden,
}: {
  title: string;
  /** What the head shows in place of the title (the title still names the slab for screen readers when it is in here). */
  heading?: ReactNode;
  icon: IconName;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  lit?: boolean;
  id?: string;
  /** Kept in the layout but not shown or reachable (the left rack's page that is not showing). */
  hidden?: boolean;
}) {
  const id = useId();
  return (
    <section
      id={sectionId}
      className={[className ? `slab ${className}` : 'slab', hidden ? 'is-paged-out' : ''].filter(Boolean).join(' ')}
      aria-labelledby={id}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      <header className="slab__head">
        <Bead on={lit} />
        <Icon name={icon} size={14} className="slab__icon" />
        <h2 id={id} className="engraved engraved--title">
          {heading ?? title}
        </h2>
        {aside && <div className="slab__aside">{aside}</div>}
      </header>
      <div className="slab__body">{children}</div>
    </section>
  );
}

/** One position of a page switch. */
export interface PagerTab<T extends string> {
  id: T;
  /** One short word, engraved on the switch. */
  label: string;
  hint: string;
  testId: string;
  /** The id(s) of what this position shows, space separated (aria-controls). */
  controls?: string;
}

/**
 * The page switch that sits in a slab head (decisions.md item 4): a recessed track with
 * engraved positions, the selected one a raised key with a lit indicator. A tab list with
 * automatic activation (arrow keys, Home, End). PagedSlab switches the pages of one slab with
 * it; the studio's left rack switches between its Land and Objects slabs with it.
 *
 * When the switch is drawn by whichever page is showing (the left rack draws it in the head of
 * that page's first slab), a page change unmounts it and mounts another: pass the same
 * `focusCarry` object to every copy, and the new one takes the focus back when the old one had it.
 */
export function SlabPager<T extends string>({
  label,
  tabs,
  value,
  onChange,
  tabId,
  focusCarry,
}: {
  label: string;
  tabs: readonly PagerTab<T>[];
  value: T;
  onChange: (id: T) => void;
  /** The id given to each tab (for aria-labelledby on its page). */
  tabId?: (id: T) => string;
  focusCarry?: { current: boolean };
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusCarry?.current) return;
    focusCarry.current = false;
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [focusCarry]);
  return (
    <div ref={list} className="pager" role="tablist" aria-label={label} onKeyDown={onTabListKeyDown}>
      {tabs.map((p) => {
        const active = p.id === value;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={tabId?.(p.id)}
            aria-selected={active}
            aria-controls={p.controls}
            tabIndex={active ? 0 : -1}
            className={active ? 'pager__tab is-active' : 'pager__tab'}
            data-testid={p.testId}
            data-hint={p.hint}
            onClick={() => {
              if (active) return;
              if (focusCarry) focusCarry.current = !!list.current?.contains(document.activeElement);
              onChange(p.id);
            }}
          >
            <span className="pager__led" aria-hidden="true" />
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

/** One page of a paged slab: its position on the switch in the head, and its controls. */
export interface SlabPage<T extends string> {
  id: T;
  /** One short word, engraved on the switch. */
  label: string;
  hint: string;
  testId: string;
  content: ReactNode;
}

/**
 * A slab with more controls than its rack has room for. The racks never grow (decisions.md
 * item 4), so a switch in the slab head picks which page fills the body. Every page shares one
 * slot as tall as the tallest, so flipping the switch never moves the panels below it, and
 * `children` stay in view under the pages whichever is showing.
 *
 * In the stacked editor (STACKED_QUERY), which scrolls, every page shows one after another and
 * the switch is left out. The pages are then plain named groups, not tab panels: a screen
 * reader must never meet tab panels whose tabs are not there.
 */
export function PagedSlab<T extends string>({
  title,
  icon,
  pages,
  page,
  onPage,
  children,
  className,
  id,
  hidden,
}: {
  title: string;
  icon: IconName;
  pages: readonly SlabPage<T>[];
  page: T;
  onPage: (id: T) => void;
  children?: ReactNode;
  className?: string;
  /** The section's id (aria-controls of the left rack's switch). */
  id?: string;
  /** Kept in the layout but not shown or reachable (the left rack's page that is not showing). */
  hidden?: boolean;
}) {
  const base = useId();
  const stacked = useMediaQuery(STACKED_QUERY);
  const tabId = (id: T) => `${base}tab-${id}`;
  const pageId = (id: T) => `${base}page-${id}`;
  const pager = stacked ? undefined : (
    <SlabPager
      label={`${title} pages`}
      tabs={pages.map((p) => ({ id: p.id, label: p.label, hint: p.hint, testId: p.testId, controls: pageId(p.id) }))}
      value={page}
      onChange={onPage}
      tabId={tabId}
    />
  );
  const classes = ['slab--paged', stacked ? 'slab--stacked' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <Slab title={title} icon={icon} aside={pager} className={classes} id={id} hidden={hidden}>
      <div className={stacked ? 'pages pages--all' : 'pages'}>
        {pages.map((p) =>
          stacked ? (
            <div key={p.id} role="group" aria-label={p.label} className="page" data-page={p.id}>
              {p.content}
            </div>
          ) : (
            <div
              key={p.id}
              role="tabpanel"
              id={pageId(p.id)}
              aria-labelledby={tabId(p.id)}
              className={p.id === page ? 'page is-active' : 'page'}
              data-page={p.id}
            >
              {p.content}
            </div>
          ),
        )}
      </div>
      {children}
    </Slab>
  );
}
