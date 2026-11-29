#!/usr/bin/env node
/**
 * Compares two screenshots pixel for pixel and prints diffStats (scripts/e2e-image.mjs) as JSON:
 * the largest channel difference (0-255), the mean absolute luminance difference and how many
 * pixels differ.
 *
 * Usage:
 *   node scripts/image-diff.mjs shots/a.png shots/b.png            # exit 1 when max > 1
 *   node scripts/image-diff.mjs a.png b.png --max 0                # exact match required
 *   node scripts/image-diff.mjs a.png b.png --box 100,50,320,180   # only inside x, y, w, h
 *
 * The objects spec uses it to show that a scene without objects renders as it did before the
 * feature (task 3.1: the preview and a final render of the default scene within 1/255).
 */
import { readFileSync } from 'node:fs';
import { decodePng, diffStats } from './e2e-image.mjs';

const args = process.argv.slice(2);
const files = [];
let max = 1;
let box = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--max') max = Number(args[++i]);
  else if (args[i] === '--box') {
    const [x, y, w, h] = args[++i].split(',').map(Number);
    box = { x, y, w, h };
  } else files.push(args[i]);
}
if (files.length !== 2 || !Number.isFinite(max)) {
  console.error('usage: node scripts/image-diff.mjs a.png b.png [--max 1] [--box x,y,w,h]');
  process.exit(2);
}
const [a, b] = files.map((f) => decodePng(readFileSync(f)));
const stats = diffStats(a, b, box);
const ok = stats !== null && stats.max <= max;
console.log(JSON.stringify({ a: files[0], b: files[1], size: [a.width, a.height], box, ...(stats ?? { error: 'frames differ in size or format' }), limit: max, ok }));
process.exit(ok ? 0 : 1);
