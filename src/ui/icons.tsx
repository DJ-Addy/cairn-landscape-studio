/**
 * Cairn's icon set. Every glyph is drawn here by hand on a 20 x 20 grid as stroked
 * paths in currentColor, so icons pick up the engraved and glowing states from CSS.
 */
import type { ReactElement } from 'react';

const C = 10;

/** Six aperture blades, each a chord from the rim towards an offset inner point. */
const apertureBlades = (() => {
  const parts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * 60 - 90) * (Math.PI / 180);
    const b = a + 1.95;
    const x0 = C + 7.6 * Math.cos(a);
    const y0 = C + 7.6 * Math.sin(a);
    const x1 = C + 3.1 * Math.cos(b);
    const y1 = C + 3.1 * Math.sin(b);
    parts.push(`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  return parts.join('');
})();

const sunRays = (() => {
  const parts: string[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * 45 * Math.PI) / 180;
    const x0 = C + 5.6 * Math.cos(a);
    const y0 = C + 5.6 * Math.sin(a);
    const x1 = C + 8 * Math.cos(a);
    const y1 = C + 8 * Math.sin(a);
    parts.push(`M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  return parts.join('');
})();

const GLYPHS = {
  orbit: (
    <>
      <circle cx="10" cy="10" r="2.3" fill="currentColor" stroke="none" />
      <path d="M16.6 8.4A6.9 6.9 0 0 0 4.4 6.1" />
      <path d="M4.1 2.9v3.4h3.4" />
      <path d="M3.4 11.6a6.9 6.9 0 0 0 12.2 2.3" />
      <path d="M15.9 17.1v-3.4h-3.4" />
    </>
  ),
  raise: (
    <>
      <path d="M2 17h16" />
      <path d="M3.3 17c2.3 0 3.4-4.6 6.7-4.6s4.4 4.6 6.7 4.6" />
      <path d="M10 9.4V2.6M7.3 5.3 10 2.6l2.7 2.7" />
    </>
  ),
  lower: (
    <>
      <path d="M2 11.8h3.1c1.7 0 2.3 4.7 4.9 4.7s3.2-4.7 4.9-4.7H18" />
      <path d="M10 2.4v6.4M7.3 6.1 10 8.8l2.7-2.7" />
    </>
  ),
  smooth: (
    <>
      <path d="M2 14.2c2.6-3.6 5-3.6 8 0s5.4 3.6 8 0" />
      <path d="M4.5 4.2h11M6.5 7.6h7" />
    </>
  ),
  dice: (
    <>
      <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3.4" />
      <circle cx="7" cy="7" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="13" cy="7" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="7" cy="13" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="13" cy="13" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  undo: (
    <>
      <path d="M7.4 4.6 3.6 8.4l3.8 3.8" />
      <path d="M4.2 8.4h7.6a4.3 4.3 0 0 1 0 8.6H8.6" />
    </>
  ),
  redo: (
    <>
      <path d="M12.6 4.6l3.8 3.8-3.8 3.8" />
      <path d="M15.8 8.4H8.2a4.3 4.3 0 0 0 0 8.6h3.2" />
    </>
  ),
  link: (
    <>
      <path d="M8.6 11.4a3.3 3.3 0 0 0 4.7.1l2.6-2.6a3.3 3.3 0 0 0-4.7-4.7l-1.1 1.1" />
      <path d="M11.4 8.6a3.3 3.3 0 0 0-4.7-.1l-2.6 2.6a3.3 3.3 0 0 0 4.7 4.7l1.1-1.1" />
    </>
  ),
  // The sample gallery: framed landscape cards stacked like prints, the front one a peak and a sun.
  samples: (
    <>
      <path d="M2.4 11.6V4.6c0-.9.7-1.6 1.6-1.6h8.4" />
      <path d="M4.6 13.8V6.8c0-.9.7-1.6 1.6-1.6h8.4" />
      <rect x="6.8" y="7.4" width="11" height="9.4" rx="1.4" />
      <path d="M8.6 15l2.8-3.6 1.9 2.1 1.2-1.2 2.1 2.7" />
      <circle cx="15" cy="9.9" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  download: (
    <>
      <path d="M10 2.8v9.4M6.4 8.8 10 12.4l3.6-3.6" />
      <path d="M3.4 13.4v2.1c0 .9.7 1.6 1.6 1.6h10c.9 0 1.6-.7 1.6-1.6v-2.1" />
    </>
  ),
  recentre: (
    <>
      <circle cx="10" cy="10" r="5.6" />
      <path d="M10 1.8v3.2M10 15v3.2M1.8 10H5M15 10h3.2" />
      <circle cx="10" cy="10" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  sun: (
    <>
      <circle cx="10" cy="10" r="3.4" />
      <path d={sunRays} />
    </>
  ),
  water: (
    <>
      <path d="M2 7.4c1.6-1.4 3.2-1.4 4.8 0s3.2 1.4 4.8 0 3.2-1.4 4.8 0" />
      <path d="M2 11.4c1.6-1.4 3.2-1.4 4.8 0s3.2 1.4 4.8 0 3.2-1.4 4.8 0" />
      <path d="M2 15.4c1.6-1.4 3.2-1.4 4.8 0s3.2 1.4 4.8 0 3.2-1.4 4.8 0" />
    </>
  ),
  aperture: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <path d={apertureBlades} />
    </>
  ),
  close: <path d="M5.2 5.2l9.6 9.6M14.8 5.2l-9.6 9.6" />,
  back: <path d="M8.2 4.6 2.8 10l5.4 5.4M3.4 10h13.8" />,
  check: <path d="M4 10.6l3.8 3.8L16 5.8" />,
  terrain: (
    <>
      <path d="M1.6 16.4 7.1 7.6l3 4.4 2.4-3.3 5.9 7.7z" />
      <path d="M5.6 10 7.1 11.2 8.4 9.6" />
    </>
  ),
  sculpt: (
    <>
      <path d="M3 17.2l6.4-6.4" />
      <circle cx="13" cy="7" r="4" />
    </>
  ),
  sphere: (
    <>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M2.9 10.4c2.3 2.4 11.9 2.4 14.2 0" />
      <path d="M6.6 6a4.2 4.2 0 0 1 2.7-1.6" />
    </>
  ),
  sky: (
    <>
      <path d="M2 15.5a8 8 0 0 1 16 0" />
      <path d="M1.4 15.5h17.2" />
      <circle cx="12.6" cy="10.4" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  haze: <path d="M3 6.2h14M1.8 10h16.4M4.2 13.8h11.6" />,
  cloud: <path d="M5.4 15.2h9.2a3.3 3.3 0 0 0 .3-6.6 4.7 4.7 0 0 0-9.1-.7 3.7 3.7 0 0 0-.4 7.3z" />,
  cloudHeight: (
    <>
      <path d="M6.6 9.6h6.6a2.4 2.4 0 0 0 .2-4.8 3.4 3.4 0 0 0-6.6-.4 2.6 2.6 0 0 0-.2 5.2z" />
      <path d="M2 17.6h16" />
      <path d="M10 12.2v3.4M8.2 13.8 10 12l1.8 1.8" />
    </>
  ),
  fog: (
    <>
      <path d="M2.6 10.4 7.6 4l2.8 3.4 2.2-2.6 4.8 5.6" />
      <path d="M2 13.4h16M3.8 16.6h12.4" />
    </>
  ),
  fogHeight: (
    <>
      <path d="M2 11.8h9.6M2 15.2h9.6" />
      <path d="M15.4 17.4V3.6M13.4 5.6l2-2 2 2" />
      <path d="M13.4 11.8h4" />
    </>
  ),
  eye: (
    <>
      <path d="M1.8 10S5 4.6 10 4.6s8.2 5.4 8.2 5.4-3.2 5.4-8.2 5.4S1.8 10 1.8 10z" />
      <circle cx="10" cy="10" r="2.6" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="7.6" />
      <path d="M10 9v5" />
      <circle cx="10" cy="6.2" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  desktop: (
    <>
      <rect x="2.4" y="3.4" width="15.2" height="10" rx="1.6" />
      <path d="M7 17h6M10 13.4V17" />
    </>
  ),
  size: (
    <>
      <circle cx="10" cy="10" r="3" />
      <circle cx="10" cy="10" r="7.4" strokeDasharray="2 2.4" />
    </>
  ),
  strength: (
    <>
      <path d="M3.2 14.6a7.2 7.2 0 1 1 13.6 0" />
      <path d="M10 12.2l3.6-4.6" />
    </>
  ),
  // Objects: a ball and a block standing on the land.
  objects: (
    <>
      <path d="M1.8 17.4h16.4" />
      <circle cx="6.4" cy="12.6" r="3.9" />
      <path d="M11.4 17.4V8.6l3.2-2.2 3.4 2.2v8.8" />
      <path d="M11.4 8.6h6.6" />
    </>
  ),
  // The six kinds: each drawn standing on a short ground line, as Add will place it.
  shapeSphere: (
    <>
      <path d="M3 17.6h14" />
      <circle cx="10" cy="10.4" r="6.2" />
      <path d="M6.6 8.4a3.9 3.9 0 0 1 2.6-2.2" />
    </>
  ),
  shapeCube: (
    <>
      <path d="M10 2.8 16.4 6.3v7.3L10 17.2 3.6 13.6V6.3z" />
      <path d="M3.6 6.3 10 9.9l6.4-3.6M10 9.9v7.3" />
    </>
  ),
  shapeCylinder: (
    <>
      <ellipse cx="10" cy="5.2" rx="5.8" ry="2.2" />
      <path d="M4.2 5.2v9.6a5.8 2.2 0 0 0 11.6 0V5.2" />
    </>
  ),
  shapeCone: (
    <>
      <path d="M10 2.6 4.1 14.6M10 2.6l5.9 12" />
      <path d="M4.1 14.6a5.9 2.2 0 0 0 11.8 0" />
      <path d="M4.1 14.6a5.9 2.2 0 0 1 11.8 0" strokeOpacity="0.45" />
    </>
  ),
  shapeRing: (
    <>
      <path d="M3 17.6h14" />
      <circle cx="10" cy="9.8" r="6.4" />
      <circle cx="10" cy="9.8" r="3.2" />
    </>
  ),
  shapeCairn: (
    <>
      <path d="M2.6 17.6h14.8" />
      <ellipse cx="10" cy="14.6" rx="6.2" ry="2.4" />
      <ellipse cx="9.3" cy="9.7" rx="4.4" ry="2.2" />
      <ellipse cx="10.3" cy="5.3" rx="2.8" ry="1.8" />
    </>
  ),
  duplicate: (
    <>
      <rect x="7.4" y="7.4" width="9.4" height="9.4" rx="1.8" />
      <path d="M12.6 4.8v-.4a1.4 1.4 0 0 0-1.4-1.4H4.4A1.4 1.4 0 0 0 3 4.4v6.8a1.4 1.4 0 0 0 1.4 1.4h.4" />
      <path d="M12.1 10v4.2M10 12.1h4.2" />
    </>
  ),
  remove: (
    <>
      <path d="M3.4 5.4h13.2" />
      <path d="M7.8 5.4V3.4h4.4v2" />
      <path d="M5.2 5.4l.9 11.4h7.8l.9-11.4" />
      <path d="M8.4 8.6v5.4M11.6 8.6v5.4" />
    </>
  ),
  lift: (
    <>
      <path d="M2.4 17.4h15.2" />
      <circle cx="10" cy="7.4" r="3.4" />
      <path d="M10 13.2v2.6M8.4 14.6 10 13l1.6 1.6" />
    </>
  ),
  turn: (
    <>
      <path d="M16.4 10a6.4 6.4 0 1 1-2.2-4.8" />
      <path d="M14.6 2.2v3.4h-3.4" />
      <circle cx="10" cy="10" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof GLYPHS;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {GLYPHS[name]}
    </svg>
  );
}
