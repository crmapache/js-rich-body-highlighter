import type { BodyBuild, BodyView, Gender, MuscleDefinition } from './types';
import { DEFAULT_BUILD } from '../core/constants';
import { MUSCLES } from './generated/legacy';
import { selectMuscles } from './load';

export { MUSCLES };
export { MUSCLE_GROUPS } from './groups';

/** Look up a muscle definition by id in the original synchronous registry. */
export function getMuscle(id: string): MuscleDefinition | undefined {
  return MUSCLES.find((m) => m.id === id);
}

/**
 * Filter the original masks or a custom registry synchronously.
 * Use loadMuscles(gender, view, build) for on-demand bundled masks.
 */
export function getMuscles(
  gender: Gender,
  view: BodyView,
  registry?: MuscleDefinition[],
  build: BodyBuild = DEFAULT_BUILD,
): MuscleDefinition[] {
  if ((registry !== undefined && !Array.isArray(registry)) ||
      (registry === undefined && build !== DEFAULT_BUILD)) {
    throw new TypeError('[MuscleMap] Expected a registry array. Use loadMuscles(gender, view, build) for bundled masks.');
  }
  return selectMuscles(gender, view, build, registry ?? MUSCLES);
}
