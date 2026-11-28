/** Linear RGB helpers shared by the sky presets, the materials and the renderer. */

/** Linear RGB triple, each channel usually in [0, 1] (light colours may exceed 1). */
export type RGB = [number, number, number];

export function linearToSrgb(x: number): number {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** CSS hex colour for a linear RGB value (clamped to [0, 1] after encoding). */
export function cssColor(c: RGB): string {
  const hex = (x: number) =>
    Math.round(linearToSrgb(x) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(c[0])}${hex(c[1])}${hex(c[2])}`;
}

export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const scaleRgb = (a: RGB, s: number): RGB => [a[0] * s, a[1] * s, a[2] * s];
