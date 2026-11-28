import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { SUN_ELEVATION_MAX, SUN_ELEVATION_MIN } from '../scene/constants';
import type { SunState } from '../scene/types';
import {
  azimuthToBearing,
  azimuthToOffset,
  bearingToAzimuth,
  CARDINALS,
  compassPointName,
  domeToSun,
  sunToDome,
  wrap360,
} from './domeMath';
import { formatBearing, formatDegrees } from './format';
import { useSvgId } from './svgId';

/** Glass radius and bezel geometry in viewBox units (the control is 200 x 200). */
const R = 80;
const CENTRE = 100;

interface SkyDomeProps {
  sun: SunState;
  cameraYaw: number;
  swatch: string;
  onSun: (sun: SunState) => void;
  onCommit?: () => void;
}

export function SkyDome({ sun, cameraYaw, swatch, onSun, onCommit }: SkyDomeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const bezelId = useSvgId('bezel');
  const dragging = useRef(false);

  const fromPointer = (e: PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scale = rect.width / 200;
    const x = (e.clientX - (rect.left + rect.width / 2)) / (R * scale);
    const y = (e.clientY - (rect.top + rect.height / 2)) / (R * scale);
    onSun(domeToSun(x, y, cameraYaw));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    (e.currentTarget.querySelector('.dome__sun') as HTMLElement | null)?.focus({ preventScroll: true });
    fromPointer(e);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) fromPointer(e);
  };
  const endDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCommit?.();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const big = e.shiftKey;
    let next: SunState | null = null;
    // Right turns the sun clockwise on the dome: a larger compass bearing, a smaller azimuth (see domeMath).
    if (e.key === 'ArrowRight') next = { ...sun, azimuth: wrap360(sun.azimuth - (big ? 15 : 5)) };
    else if (e.key === 'ArrowLeft') next = { ...sun, azimuth: wrap360(sun.azimuth + (big ? 15 : 5)) };
    else if (e.key === 'ArrowUp')
      next = { ...sun, elevation: Math.min(SUN_ELEVATION_MAX, sun.elevation + (big ? 10 : 2)) };
    else if (e.key === 'ArrowDown')
      next = { ...sun, elevation: Math.max(SUN_ELEVATION_MIN, sun.elevation - (big ? 10 : 2)) };
    if (next) {
      e.preventDefault();
      onSun(next);
    }
  };

  const bearing = azimuthToBearing(sun.azimuth);
  const p = sunToDome(sun, cameraYaw);
  const sx = CENTRE + p.x * R;
  const sy = CENTRE + p.y * R;
  const ringR = Math.max(0, Math.min(1.05, Math.hypot(p.x, p.y))) * R;
  const sunStyle = { left: `${sx / 2}%`, top: `${sy / 2}%` } as CSSProperties;
  const haloStyle = {
    background: `radial-gradient(circle at ${sx / 2}% ${sy / 2}%, rgba(255,226,160,.55) 0, rgba(255,190,90,.18) 12%, rgba(255,190,90,0) 30%)`,
  } as CSSProperties;

  const ticks: string[] = [];
  for (let a = 0; a < 360; a += 15) {
    const o = azimuthToOffset(a, cameraYaw);
    const major = a % 45 === 0;
    const r0 = R + 3;
    const r1 = R + (major ? 9 : 6);
    ticks.push(
      `M${(CENTRE + o.x * r0).toFixed(2)} ${(CENTRE + o.y * r0).toFixed(2)}L${(CENTRE + o.x * r1).toFixed(2)} ${(CENTRE + o.y * r1).toFixed(2)}`,
    );
  }

  return (
    <div
      ref={ref}
      className="dome"
      data-testid="sky-dome"
      data-hint="Sky dome, seen from above with your view pointing up. Drag the sun: the rim is the horizon, the centre is straight overhead."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
    >
      {/* The bezel and its soft shadow never change, while the compass scale on it turns with the
          view. Kept apart (and on their own layers, see .dome__bezel), so an orbit redraws only
          the thin scale, never the blurred shadow or the panel behind it. */}
      <svg className="dome__bezel" viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id={bezelId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#5a5c62" />
            <stop offset="0.5" stopColor="#2e3034" />
            <stop offset="1" stopColor="#1b1c1f" />
          </linearGradient>
        </defs>
        <circle cx={CENTRE} cy={CENTRE} r={99} fill={`url(#${bezelId})`} />
        <circle cx={CENTRE} cy={CENTRE} r={98.2} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="0.8" />
      </svg>
      <svg className="dome__scale" viewBox="0 0 200 200" aria-hidden="true">
        <path d={ticks.join('')} stroke="#bdb6a6" strokeOpacity="0.55" strokeWidth="1" strokeLinecap="round" />
        {CARDINALS.map((c) => {
          const o = azimuthToOffset(bearingToAzimuth(c.bearing), cameraYaw);
          return (
            <text
              key={c.label}
              x={CENTRE + o.x * (R + 13.5)}
              y={CENTRE + o.y * (R + 13.5)}
              className={c.label === 'N' ? 'dome__cardinal is-north' : 'dome__cardinal'}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {c.label}
            </text>
          );
        })}
      </svg>
      <div className="dome__glass">
        <div className="dome__sky" style={{ background: swatch }} />
        <div className="dome__halo" style={haloStyle} />
        <svg className="dome__lines" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx={CENTRE} cy={CENTRE} r={R * (2 / 3)} className="dome__ring" />
          <circle cx={CENTRE} cy={CENTRE} r={R / 3} className="dome__ring" />
          <path d={`M${CENTRE - R} ${CENTRE}H${CENTRE + R}M${CENTRE} ${CENTRE - R}V${CENTRE + R}`} className="dome__cross" />
          <circle cx={CENTRE} cy={CENTRE} r={ringR} className="dome__alt" />
          <line x1={CENTRE} y1={CENTRE} x2={sx} y2={sy} className="dome__needle" />
          <path d={`M${CENTRE} ${CENTRE + R - 9}l-5 8h10z`} className="dome__view" />
        </svg>
      </div>
      <div
        className="dome__sun"
        style={sunStyle}
        role="slider"
        tabIndex={0}
        aria-label="Sun position"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(bearing) % 360}
        aria-valuetext={`Bearing ${formatBearing(bearing)} (${compassPointName(bearing)}), elevation ${formatDegrees(sun.elevation)}`}
        onKeyDown={onKeyDown}
        onKeyUp={() => onCommit?.()}
      />
    </div>
  );
}
