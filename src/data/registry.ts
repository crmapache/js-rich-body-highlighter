import type { BodyView, Gender, MuscleDefinition, MuscleGroup } from './types';
import { FRONT_MUSCLES } from './muscles/front';
import { BACK_MUSCLES } from './muscles/back';

/** The full default muscle registry (all genders and views). */
export const MUSCLES: MuscleDefinition[] = [...FRONT_MUSCLES, ...BACK_MUSCLES];

/**
 * Canonical muscle groups, in head-to-toe display order. Every entry in the
 * built-in registry uses one of these. Handy for building legends, pickers, or
 * preset UIs without hard-coding the list.
 */
export const MUSCLE_GROUPS: MuscleGroup[] = [
  'neck',
  'chest',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'serratus',
  'upper_back',
  'lats',
  'lower_back',
  'glutes',
  'hip_flexors',
  'quads',
  'adductors',
  'hamstrings',
  'calves',
  'tibialis',
];

const byId = new Map<string, MuscleDefinition>(MUSCLES.map((m) => [m.id, m]));

/** Look up a muscle definition by id in the default registry. */
export function getMuscle(id: string): MuscleDefinition | undefined {
  return byId.get(id);
}

/**
 * Muscles for a given gender + view, from `registry` (defaults to the built-in
 * one). Male and female anatomy differ, so masks are filtered by both.
 */
export function getMuscles(
  gender: Gender,
  view: BodyView,
  registry: MuscleDefinition[] = MUSCLES,
): MuscleDefinition[] {
  return registry.filter((m) => m.gender === gender && m.view === view);
}
