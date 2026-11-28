import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cameraBasis, dot, type Vec3 } from '../scene/math';
import { formatDegrees } from './format';
import { useSvgId } from './svgId';

const SIZE = 72;
const C = SIZE / 2;
const RADIUS = SIZE / 2 - 5;
const DEG = Math.PI / 180;
/** Degrees of orbit per pixel of trackball drag. */
const DRAG_GAIN = 1.6;

interface Line {
  front: string;
  back: string;
  equator: boolean;
}

/** Latitude and longitude lines of a globe, projected for the current camera, split into near and far halves. */
function globeLines(yaw: number, pitch: number): Line[] {
  const basis = cameraBasis({ yaw, pitch, distance: 1, fov: 45 });
  const project = (p: Vec3) => ({
    x: C + dot(p, basis.right) * RADIUS,
    y: C - dot(p, basis.up) * RADIUS,
    near: -dot(p, basis.forward) > 0,
  });
  const trace = (pts: Vec3[], equator: boolean): Line => {
    let front = '';
    let back = '';
    let prevNear: boolean | null = null;
    for (const p of pts) {
      const q = project(p);
      const seg = `${prevNear === q.near ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      if (q.near) front += seg;
      else back += seg;
      prevNear = q.near;
    }
    return { front, back, equator };
  };
  const lines: Line[] = [];
  for (let lon = 0; lon < 180; lon += 30) {
    const pts: Vec3[] = [];
    for (let t = 0; t <= 360; t += 10) {
      const a = t * DEG;
      const l = lon * DEG;
      pts.push([Math.cos(a) * Math.sin(l), Math.sin(a), Math.cos(a) * Math.cos(l)]);
    }
    lines.push(trace(pts, false));
  }
  for (const lat of [-60, -30, 0, 30, 60]) {
    const pts: Vec3[] = [];
    for (let t = 0; t <= 360; t += 10) {
      const a = t * DEG;
      const f = lat * DEG;
      pts.push([Math.cos(f) * Math.sin(a), Math.sin(f), Math.cos(f) * Math.cos(a)]);
    }
    lines.push(trace(pts, lat === 0));
  }
  return lines;
}

export function Trackball({
  yaw,
  pitch,
  onOrbit,
  onCommit,
}: {
  yaw: number;
  pitch: number;
  onOrbit: (dYaw: number, dPitch: number) => void;
  onCommit?: () => void;
}) {
  const last = useRef<{ x: number; y: number } | null>(null);
  const shade = useSvgId('ball');
  const lines = useMemo(() => globeLines(yaw, pitch), [yaw, pitch]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    last.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const l = last.current;
    if (!l) return;
    const dx = e.clientX - l.x;
    const dy = e.clientY - l.y;
    last.current = { x: e.clientX, y: e.clientY };
    if (dx || dy) onOrbit(-dx * DRAG_GAIN, dy * DRAG_GAIN);
  };
  const end = () => {
    if (!last.current) return;
    last.current = null;
    onCommit?.();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 15 : 5;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      onOrbit(m[0], m[1]);
    }
  };

  return (
    <div
      className="trackball"
      role="slider"
      tabIndex={0}
      aria-label="Camera trackball"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(yaw)}
      aria-valuetext={`Turn ${formatDegrees(yaw)}, tilt ${formatDegrees(pitch)}`}
      data-hint="Trackball: drag to turn and tilt the camera around the terrain. Arrow keys work too."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onKeyUp={() => onCommit?.()}
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <defs>
          <radialGradient id={shade} cx="36%" cy="30%" r="78%">
            <stop offset="0" stopColor="#9a9da4" />
            <stop offset="0.35" stopColor="#4d5057" />
            <stop offset="0.8" stopColor="#202125" />
            <stop offset="1" stopColor="#141517" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r={RADIUS} fill={`url(#${shade})`} />
        {lines.map((l, i) => (
          <path key={`b${i}`} d={l.back} className="trackball__back" />
        ))}
        {lines.map((l, i) => (l.equator ? <path key={`g${i}`} d={l.front} className="trackball__glow" /> : null))}
        {lines.map((l, i) => (
          <path key={`f${i}`} d={l.front} className={l.equator ? 'trackball__equator' : 'trackball__front'} />
        ))}
        <ellipse cx={C - 8} cy={C - 13} rx={12} ry={7} className="trackball__gloss" />
        <circle cx={C} cy={C} r={RADIUS} className="trackball__rim" />
      </svg>
    </div>
  );
}
