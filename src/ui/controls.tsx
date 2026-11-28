/**
 * Tactile building blocks: indicator beads, glossy gel buttons, recessed sliders,
 * the rocker switch, LCD readouts, keycaps and the engraved panel slab.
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
} from 'react';
import { Icon, type IconName } from './icons';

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
  onClick,
}: {
  icon: IconName;
  caption: string;
  pressed?: boolean;
  hint: string;
  keyHint?: string;
  testId?: string;
  onClick: () => void;
}) {
  return (
    <div className="socket" data-hint={hint} data-key={keyHint}>
      <span className="socket__well">
        <GelButton
          shape="round"
          icon={icon}
          pressed={pressed}
          aria-label={caption}
          testId={testId}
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
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
  const n = radios.length;
  let next: number;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = n - 1;
  else return;
  e.preventDefault();
  radios[next].focus();
  radios[next].click();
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
  icon,
  aside,
  children,
  className,
  lit = true,
}: {
  title: string;
  icon: IconName;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  lit?: boolean;
}) {
  const id = useId();
  return (
    <section className={className ? `slab ${className}` : 'slab'} aria-labelledby={id}>
      <header className="slab__head">
        <Bead on={lit} />
        <Icon name={icon} size={14} className="slab__icon" />
        <h2 id={id} className="engraved engraved--title">
          {title}
        </h2>
        {aside && <div className="slab__aside">{aside}</div>}
      </header>
      <div className="slab__body">{children}</div>
    </section>
  );
}
