import type { MuscleGroup } from './types';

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
