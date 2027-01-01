import type { MuscleDefinition } from './types';

/**
 * Carries the split of a bundled outline through `{ ...mask }` copies without
 * changing the JSON of the public registry. The key is global, so masks and
 * engine still agree when an app ends up with two copies of the package.
 */
const SPLIT: unique symbol = Symbol.for('js-rich-body-highlighter.split') as never;

/** `d` is the outline the index belongs to. A copy with an edited one no longer matches. */
interface Split {
  at: number;
  d: string;
}

/** Called by the generated modules with the start of the half on the right of the screen. */
export function paired(mask: MuscleDefinition, at: number): MuscleDefinition {
  return { ...mask, [SPLIT]: { at, d: mask.d } satisfies Split } as MuscleDefinition;
}

export interface SidePaths {
  left: string;
  right: string;
}

/**
 * The two halves of a paired mask, named from the person's point of view. A
 * mask nobody has marked up stays whole: guessing where to cut somebody else's
 * drawing would mislabel it.
 */
export function sidesOf(mask: MuscleDefinition): SidePaths | undefined {
  if (mask.side) return undefined;
  if (mask.sidePaths) return mask.sidePaths;
  const split = (mask as { [SPLIT]?: Split })[SPLIT];
  if (split?.d !== mask.d) return undefined;
  const first = mask.d.slice(0, split.at);
  const second = mask.d.slice(split.at);
  // Facing us, the person's left is on the right of the screen.
  return mask.view === 'front' ? { left: second, right: first } : { left: first, right: second };
}
