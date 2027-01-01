import type { BodyView, MuscleGroup, MuscleTarget, Side, Theme } from 'js-rich-body-highlighter/lazy';

export const levels = { primary: 70, secondary: 45, tertiary: 24 } as const;
type Intensity = (typeof levels)[keyof typeof levels] | 0;
export type Load = { group: MuscleGroup; side?: Side; intensity: Intensity };

interface Preset {
  label: string;
  view: BodyView;
  primary: MuscleGroup[];
  secondary?: MuscleGroup[];
  tertiary?: MuscleGroup[];
}

// The same muscle groups work across builds, views and genders.
export const workouts: Preset[] = [
  {
    label: 'Full body',
    view: 'front',
    primary: ['chest', 'lats', 'quads', 'glutes'],
    secondary: ['shoulders', 'upper_back', 'hamstrings', 'adductors', 'abs'],
    tertiary: [
      'neck',
      'biceps',
      'triceps',
      'forearms',
      'lower_back',
      'obliques',
      'serratus',
      'hip_flexors',
      'calves',
      'tibialis',
    ],
  },
  {
    label: 'Push',
    view: 'front',
    primary: ['chest'],
    secondary: ['shoulders', 'triceps'],
    tertiary: ['serratus'],
  },
  {
    label: 'Pull',
    view: 'back',
    primary: ['lats'],
    secondary: ['upper_back', 'biceps'],
    tertiary: ['forearms'],
  },
  {
    label: 'Legs',
    view: 'front',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'adductors'],
    tertiary: ['hip_flexors', 'calves', 'tibialis'],
  },
  {
    label: 'Chest + Triceps',
    view: 'front',
    primary: ['chest'],
    secondary: ['triceps'],
    tertiary: ['shoulders'],
  },
  {
    label: 'Back + Biceps',
    view: 'back',
    primary: ['lats'],
    secondary: ['upper_back', 'biceps'],
    tertiary: ['lower_back', 'forearms'],
  },
  {
    label: 'Shoulders + Arms',
    view: 'front',
    primary: ['shoulders'],
    secondary: ['biceps', 'triceps'],
    tertiary: ['forearms'],
  },
  {
    label: 'Core',
    view: 'front',
    primary: ['abs'],
    secondary: ['obliques'],
    tertiary: ['serratus', 'lower_back', 'hip_flexors'],
  },
  {
    label: 'Upper body',
    view: 'front',
    primary: ['chest', 'lats'],
    secondary: ['shoulders', 'upper_back'],
    tertiary: ['biceps', 'triceps', 'forearms'],
  },
];

export function sample(index: number): Load[] {
  const workout = workouts[index]!;
  return (['primary', 'secondary', 'tertiary'] as const).flatMap(role =>
    (workout[role] ?? []).map(group => ({ group, intensity: levels[role] })),
  );
}

export function intensityOf(loads: Load[], { group, side }: MuscleTarget): Intensity {
  const item = loads.find(load => load.group === group && (!load.side || load.side === side));
  return item?.intensity ?? 0;
}

export function nextLevel(value: Intensity): Intensity {
  if (value === levels.primary) return levels.secondary;
  if (value === levels.secondary) return levels.tertiary;
  return value === levels.tertiary ? 0 : levels.primary;
}

// Store equal halves as a single highlight and omit unpainted muscles.
export function setLoad(loads: Load[], target: MuscleTarget, value: Intensity): Load[] {
  const { group, side } = target;
  if (!group) return loads;
  const left = side === 'right' ? intensityOf(loads, { group, side: 'left' }) : value;
  const right = side === 'left' ? intensityOf(loads, { group, side: 'right' }) : value;
  const next = loads.filter(load => load.group !== group);
  const at = loads.findIndex(load => load.group === group);
  const entries: Load[] =
    left === right
      ? [{ group, intensity: left }]
      : [
          { group, side: 'left', intensity: left },
          { group, side: 'right', intensity: right },
        ];
  next.splice(at < 0 ? next.length : at, 0, ...entries.filter(load => load.intensity));
  return next;
}

// A flat mask shows red mixed with the illustration's median gray instead of
// mixing with each pixel separately. The input intensities stay the same.
export function flatScale(theme: Theme): string[] {
  return theme === 'light' ? ['#a0a0a0', '#a00000'] : ['#7b7b7b', '#7b0000'];
}
