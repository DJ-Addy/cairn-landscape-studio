/** Split a CSS background value into its comma-separated layers, ignoring commas inside parentheses. */
export function splitLayers(background: string): string[] {
  const layers: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < background.length; i++) {
    const ch = background[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      layers.push(background.slice(start, i).trim());
      start = i + 1;
    }
  }
  layers.push(background.slice(start).trim());
  return layers.filter(Boolean);
}

/**
 * The big sky dome is seen from straight above, so its sky gradient must run from the zenith
 * at the centre to the horizon at the rim. A preset swatch paints a dome from the side
 * (a top-to-bottom gradient under a sun disc), so keep only its base gradient and turn it
 * radial. Anything unexpected falls back to the swatch's last layer as-is.
 */
export function overheadSky(swatch: string): string {
  const base = splitLayers(swatch).pop() ?? swatch;
  const m = /^linear-gradient\(\s*(?:to bottom|180deg)\s*,(.*)\)$/s.exec(base);
  return m ? `radial-gradient(circle closest-side, ${m[1].trim()})` : base;
}
