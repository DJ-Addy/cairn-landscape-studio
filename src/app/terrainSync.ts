/**
 * Keeps one live heightmap in step with the scene's terrain.
 *
 * The map is rebuilt (generateBase + every stroke) when the seed, preset or shape changes, or when
 * the stroke list changes in any way other than "the stroke we just drew was appended":
 * undo, redo and opening a link all rebuild. The stroke being drawn is applied to the live
 * map dab by dab while dragging, so appending it afterwards must not rebuild.
 */
import { buildHeightmap, shapesEqual } from '../terrain';
import type { BrushStroke, TerrainState } from '../scene/types';

export function strokesEqual(a: BrushStroke, b: BrushStroke): boolean {
  if (a === b) return true;
  if (a.mode !== b.mode || a.radius !== b.radius || a.strength !== b.strength) return false;
  if (a.points.length !== b.points.length) return false;
  for (let i = 0; i < a.points.length; i++) if (a.points[i] !== b.points[i]) return false;
  return true;
}

function listsEqual(a: readonly BrushStroke[], b: readonly BrushStroke[], count: number): boolean {
  for (let i = 0; i < count; i++) if (!strokesEqual(a[i], b[i])) return false;
  return true;
}

/**
 * Only the shape differs: the same seed, preset and stroke list (by reference). The engine
 * defers such a change to the next animation frame, so a Shape drag rebuilds once per frame.
 */
export function onlyShapeChanged(a: TerrainState, b: TerrainState): boolean {
  return a.seed === b.seed && a.preset === b.preset && a.strokes === b.strokes && !shapesEqual(a.shape, b.shape);
}

export class TerrainSync {
  /** The live heightmap the renderer shows. Replaced (not mutated) on rebuild. */
  heights: Float32Array;
  private terrain: TerrainState;
  private expected: BrushStroke | null = null;

  constructor(
    terrain: TerrainState,
    private readonly build: (t: TerrainState) => Float32Array = buildHeightmap,
  ) {
    this.terrain = terrain;
    this.heights = build(terrain);
  }

  /** Call right before appending a stroke that is already applied to `heights`. */
  expectAppend(stroke: BrushStroke): void {
    this.expected = stroke;
  }

  /** Brings the live map up to date. Returns true when it was rebuilt from scratch. */
  sync(next: TerrainState): boolean {
    const prev = this.terrain;
    if (next === prev) return false;
    const expected = this.expected;
    this.expected = null;
    this.terrain = next;
    if (next.seed === prev.seed && next.preset === prev.preset && shapesEqual(next.shape, prev.shape)) {
      if (next.strokes === prev.strokes) return false;
      const n = prev.strokes.length;
      if (
        expected &&
        next.strokes.length === n + 1 &&
        strokesEqual(next.strokes[n], expected) &&
        listsEqual(prev.strokes, next.strokes, n)
      ) {
        return false;
      }
      if (next.strokes.length === n && listsEqual(prev.strokes, next.strokes, n)) return false;
    }
    this.heights = this.build(next);
    return true;
  }
}
