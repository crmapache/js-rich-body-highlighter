import type { MuscleDefinition } from '../data/types';
import { checkCrop } from './frame';
import { createColorScale } from './scale';
import type { ColorScale, Crop, Highlight, MapOptions, MuscleTarget, TargetBy } from './types';

// One source of truth for the option keys wrappers forward to the engine. The
// `satisfies Record<keyof MapOptions, 1>` makes it EXHAUSTIVE: add an
// option to MapOptions and forget it here and this fails to compile.
const OPTION_KEY_SET = {
  view: 1,
  gender: 1,
  build: 1,
  theme: 1,
  crop: 1,
  highlights: 1,
  width: 1,
  height: 1,
  color: 1,
  colorScale: 1,
  blendMode: 1,
  hoverHighlight: 1,
  hoverIntensity: 1,
  hoverColor: 1,
  selectedColor: 1,
  selectedIntensity: 1,
  outline: 1,
  hoverOutline: 1,
  selectedOutline: 1,
  outlineWidth: 1,
  transitionDuration: 1,
  targetBy: 1,
  selection: 1,
  selected: 1,
  defaultSelected: 1,
  disabledTargets: 1,
  interactive: 1,
  labels: 1,
  tooltip: 1,
  ariaLabel: 1,
  bodySrc: 1,
  registry: 1,
  className: 1,
  onMuscleEnter: 1,
  onMuscleLeave: 1,
  onMuscleClick: 1,
  onSelectionChange: 1,
  onReady: 1,
  onMapError: 1,
} satisfies Record<keyof MapOptions, 1>;

/** Every {@link MapOptions} key, for wrappers to forward exhaustively. */
const MUSCLE_MAP_OPTION_KEYS = Object.keys(OPTION_KEY_SET) as Array<keyof MapOptions>;

/** Options that decide which body is shown. Passing one again retries a failed load. */
export const BODY_KEYS = ['view', 'gender', 'build', 'theme', 'bodySrc', 'registry'] as const;

/**
 * Handlers a wrapper always passes without knowing whether anyone listens. They
 * must not turn a plain picture into a row of buttons.
 */
export const passive = new WeakSet<object>();

/** Copy just the engine options out of a wider props object. */
export function pickOptions(source: object): MapOptions {
  const out: Record<string, unknown> = {};
  for (const key of MUSCLE_MAP_OPTION_KEYS) out[key] = (source as Record<string, unknown>)[key];
  return out as MapOptions;
}

/** What the pointer and the keyboard work on. */
export function targetByOf(options: MapOptions): TargetBy {
  return (options.selection ?? 'none') === 'none' ? options.targetBy ?? 'id' : selectByOf(options);
}

/** The kind of targets a selection holds, also while selecting is switched off. */
export function selectByOf(options: MapOptions): TargetBy {
  return options.targetBy ?? 'group';
}

/** Options checked and compiled once per update, so drawing does not have to. */
export interface Compiled {
  highlights: readonly Highlight[];
  disabledTargets: readonly MuscleTarget[];
  crop: Crop;
  scale?: ColorScale;
  outlineWidth: number;
  transitionDuration: number;
  selectedIntensity?: number;
}

function oneOf(name: string, value: unknown, allowed: readonly string[]): void {
  if (value !== undefined && !allowed.includes(value as string)) {
    throw new RangeError(`[MuscleMap] Unknown ${name} ${String(value)}. Expected ${allowed.join(', ')}`);
  }
}

function size(name: string, value: number | undefined, fallback: number): number {
  const number = value ?? fallback;
  if (!Number.isFinite(number) || number < 0) {
    throw new RangeError(`[MuscleMap] ${name} must be zero or more, got ${String(value)}`);
  }
  return number;
}

/** Plain JavaScript may leave holes in a list. They are skipped, a wrong type is refused. */
function list<T extends object>(name: string, value: readonly T[] | undefined): readonly T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new TypeError(`[MuscleMap] ${name} must be an array`);
  return value.filter((entry) => typeof entry === 'object' && entry !== null);
}

function checkRegistry(registry: readonly MuscleDefinition[] | undefined): void {
  for (const { id, side, sidePaths } of list('registry', registry)) {
    if (sidePaths && (side || !sidePaths.left || !sidePaths.right)) {
      throw new TypeError(`[MuscleMap] Mask "${id}" needs both sidePaths and no side of its own`);
    }
  }
}

/** Throws on anything the map cannot show, before the change is applied. */
export function compile(options: MapOptions): Compiled {
  oneOf('selection', options.selection, ['none', 'single', 'multiple']);
  oneOf('targetBy', options.targetBy, ['id', 'id-side', 'group', 'group-side']);
  list('selected', options.selected);
  list('defaultSelected', options.defaultSelected);
  checkRegistry(options.registry);
  const { crop = 'none', colorScale, selectedColor, selectedIntensity = selectedColor ? 100 : undefined } = options;
  checkCrop(crop);
  return {
    highlights: list('highlights', options.highlights ?? undefined),
    disabledTargets: list('disabledTargets', options.disabledTargets),
    crop: Array.isArray(crop) ? list('crop', crop as readonly MuscleTarget[]) : crop,
    scale: typeof colorScale === 'function' ? colorScale : colorScale && createColorScale(colorScale),
    outlineWidth: size('outlineWidth', options.outlineWidth, 2),
    transitionDuration: size('transitionDuration', options.transitionDuration, 0),
    selectedIntensity: selectedIntensity === undefined
      ? undefined
      : Math.min(100, size('selectedIntensity', selectedIntensity, 0)),
  };
}
