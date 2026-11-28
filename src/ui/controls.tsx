/**
 * Tactile building blocks: indicator beads, glossy gel buttons, recessed sliders,
 * the rocker switch, LCD readouts, keycaps and the engraved panel slab.
 */
import { useId, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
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

export function Slider({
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
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const style = { '--fill': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties;
  return (
    <div className={`slider slider--${tone}`} data-hint={hint} data-key={keyHint}>
      <div className="slider__top">
        <label htmlFor={id} className="engraved engraved--label">
          {icon && <Icon name={icon} size={13} />}
          {label}
        </label>
        <output htmlFor={id} className="slider__value">
          {format(value)}
        </output>
      </div>
      <input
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
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </div>
  );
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
