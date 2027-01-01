import type {
  BodyBuild,
  BodyView,
  Gender,
  MuscleDefinition,
  MuscleGroup,
  MuscleSide,
  Theme,
} from '../data/types';
import type { MuscleMap } from './MuscleMap';

/** The person's own side. Facing us, their left is on the right of the screen. */
export type Side = NonNullable<MuscleSide>;

/** One muscle or muscle group, optionally narrowed to a side. Safe to store as JSON. */
export type MuscleTarget = (
  | { id: string; group?: never }
  | { group: MuscleGroup; id?: never }
) & { side?: Side };

/**
 * What hovering, selecting and the keyboard work on: a single mask, a whole
 * group, or either of them on one side of the body.
 */
export type TargetBy = 'id' | 'id-side' | 'group' | 'group-side';

/** A rectangle in the coordinates of the bundled bodies, the same units as mask paths. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Highlight {
  /** Target one registry mask by its id. */
  id?: string;
  /**
   * Or target a whole muscle group (e.g. `'chest'`) - lights up every mask of
   * that group in the current gender + view. Most callers think in groups.
   */
  group?: MuscleGroup;
  /**
   * Only this side of the person. Wins over an entry for the same muscle that
   * names no side, even when its intensity is lower or zero.
   */
  side?: Side;
  /** 0–100. Mapped to layer opacity, or to a color when `colorScale` is set. */
  intensity: number;
  /** Per-highlight color. Falls back to `colorScale`, then the global `color`. */
  color?: string;
  /** Outline color of this muscle, `'none'` to remove an inherited one. */
  outline?: string;
}

/** Identifies the muscle behind a hover/click event. */
export interface MuscleEventTarget {
  /** Registry mask id (e.g. `'pectoralis_female'`). */
  id: string;
  /** Muscle group (e.g. `'chest'`). */
  group: MuscleGroup;
  /** Human-readable name (e.g. `'Pectoralis major'`). */
  name: string;
}

/** A muscle as the map shows it right now, before its label is put together. */
export interface MuscleState extends MuscleEventTarget {
  /** What the map selects when this muscle is clicked. Depends on `targetBy`. */
  target: MuscleTarget;
  view: BodyView;
  /** The side under the pointer when `targetBy` tells sides apart, otherwise null. */
  side: MuscleSide;
  /** Intensity from `highlights`, without hover or selection. */
  intensity: number;
  selected: boolean;
}

/** Details that come with every muscle event. */
export interface MuscleInfo extends MuscleState {
  /** The localized name a tooltip shows and a screen reader announces. */
  label: string;
}

/** Names shown in tooltips and read by screen readers. */
export interface Labels {
  groups?: Readonly<Record<string, string>>;
  ids?: Readonly<Record<string, string>>;
  sides?: Partial<Record<Side, string>>;
  /** Builds the whole label, e.g. to put the side before the muscle. */
  format?: (muscle: MuscleState) => string;
}

/** What a click or a key press changed. `target` is null when everything was cleared. */
export type SelectionChange =
  | { target: MuscleTarget; selected: boolean }
  | { target: null; selected: false };

/** One entry of {@link MuscleMap.getTargets}, for building a legend or a list. */
export interface TargetEntry {
  target: MuscleTarget;
  label: string;
  selected: boolean;
  disabled: boolean;
  /** The element that holds keyboard focus for this muscle. */
  element: SVGPathElement;
}

/** Turns an intensity into a CSS color. */
export type ColorScale = (intensity: number) => string;

/** `[value, color]` pairs in ascending order. */
export type ColorStops = readonly (readonly [value: number, color: string])[];

/** Part of the body to show. */
export type Crop = 'none' | 'body' | 'upper' | 'lower' | Rect | readonly MuscleTarget[];

/**
 * Body image source override. A single string is used for the currently shown
 * view; pass `{ front, back }` to set both. When set, it wins over the bundled
 * gender/theme default.
 */
export type BodySrc = string | Partial<Record<BodyView, string>>;

/** Options added in 0.4.0. Every one of them is off or neutral by default. */
interface AddedOptions {
  /**
   * What hovering, selecting and the keyboard work on. Default `'group'` when
   * `selection` is on, because groups survive a change of gender or view, and
   * `'id'` otherwise.
   */
  targetBy?: TargetBy;
  /** Let people pick muscles. Default `'none'`. */
  selection?: 'none' | 'single' | 'multiple';
  /** The selection, owned by your app. The map only proposes changes. */
  selected?: readonly MuscleTarget[];
  /** The initial selection when the map keeps track of it itself. */
  defaultSelected?: readonly MuscleTarget[];
  /** Muscles that cannot be hovered, focused or selected. */
  disabledTargets?: readonly MuscleTarget[];
  /** `false` turns the map into a picture: no hover, clicks, focus or tooltip. Default `true`. */
  interactive?: boolean;

  /**
   * Color by intensity: a list of colors from 0 to 100, or a function. Muscles
   * are then painted at full strength, so use alpha in the colors to soften them.
   */
  colorScale?: readonly string[] | ColorScale;
  /** Color of selected muscles. Default: their own color. */
  selectedColor?: string;
  /** Strength of the paint on selected muscles, 0–100. Default: unchanged, 100 with `selectedColor`. */
  selectedIntensity?: number;
  /** Outline color of every muscle. Default none. */
  outline?: string;
  /** Outline color of selected muscles. Default `'#2563eb'`, `'none'` to remove. */
  selectedOutline?: string;
  /** Outline color of the hovered muscle. Default none. */
  hoverOutline?: string;
  /** Width of every outline in CSS pixels, at any size of the map. Default `2`. */
  outlineWidth?: number;
  /** Fade color, opacity and outline changes, in milliseconds. Default `0`. */
  transitionDuration?: number;

  /** Translated names. */
  labels?: Labels;
  /** Show the label next to the muscle, or the text a function returns. Default `false`. */
  tooltip?: boolean | ((muscle: MuscleInfo) => string | null | undefined);
  /** Accessible name of the whole map. Default `'Muscle map, front'` and so on. */
  ariaLabel?: string;
  /** Show only a part of the body: a preset, a rectangle, or some muscles up close. Default `'none'`. */
  crop?: Crop;

  /** Fires when a person changes the selection, and on `clearSelection()`. */
  onSelectionChange?: (selected: readonly MuscleTarget[], change: SelectionChange) => void;
  /** Fires each time a body is on screen with its masks. */
  onReady?: (map: MuscleMap) => void;
  /** Fires when a body fails to load. The previous one stays on screen. */
  onMapError?: (error: unknown) => void;
}

/**
 * Options of a single view. Kept as it was before 0.4.0, so code that passes
 * `options.view` on to `loadMuscles` still compiles. Use {@link MapOptions} for
 * `view: 'both'`, `theme: 'auto'` and the event details.
 */
export interface MuscleMapOptions extends AddedOptions {
  /** Which view to render. Default `'front'`. */
  view?: BodyView;
  /** Which body to render. Default `'male'`. */
  gender?: Gender;
  /** Body proportions. Defaults to the original 'mesomorph' illustrations. */
  build?: BodyBuild;
  /** Light or dark body illustration. Default `'light'`. */
  theme?: Theme;
  /** Data-driven highlights. */
  highlights?: Highlight[];
  /** Width of the map: number (px) or CSS string. Default `'100%'`. */
  width?: number | string;
  /** Height. Default `'auto'` (derived from the body aspect ratio). */
  height?: number | string;
  /** Highlight color. Default red (`#ff0000`). */
  color?: string;
  /** CSS blend mode for the highlight layer. Default `'multiply'`. */
  blendMode?: string;
  /** Whether hovering a muscle highlights it. Default `true`. */
  hoverHighlight?: boolean;
  /** Intensity (0–100) applied on hover. Default `35`. */
  hoverIntensity?: number;
  /** Color used for the hovered muscle. Falls back to the muscle's own color. */
  hoverColor?: string;
  /** Override the body image(s). Defaults to the bundled illustration. */
  bodySrc?: BodySrc;
  /** Override the masks. Entries may target a single build or all builds. */
  registry?: MuscleDefinition[];
  /** Extra class applied to the root `<svg>`. */
  className?: string;
  /** Fires when the pointer enters a muscle (no event when fired programmatically). */
  onMuscleEnter?: (muscle: MuscleEventTarget, event?: MouseEvent) => void;
  /** Fires when a muscle is left, incl. on view/gender/registry change while hovered. */
  onMuscleLeave?: (muscle: MuscleEventTarget, event?: MouseEvent) => void;
  /** Fires on click of a muscle. */
  onMuscleClick?: (muscle: MuscleEventTarget, event: MouseEvent) => void;
}

type MuscleHandler<E> = (muscle: MuscleEventTarget, event: E, info: MuscleInfo) => void;

/** Everything the map and its wrappers accept. */
export type MapOptions = Omit<
  MuscleMapOptions,
  'view' | 'theme' | 'onMuscleEnter' | 'onMuscleLeave' | 'onMuscleClick'
> & {
  /** Which view to render, or both side by side. Default `'front'`. */
  view?: BodyView | 'both';
  /** Body illustration. `'auto'` follows the color scheme of the system. Default `'light'`. */
  theme?: Theme | 'auto';
  /** Fires when the pointer or keyboard focus enters a muscle. No event for the keyboard. */
  onMuscleEnter?: MuscleHandler<MouseEvent | undefined>;
  /** Fires when a muscle is left, incl. when it disappears while hovered. */
  onMuscleLeave?: MuscleHandler<MouseEvent | undefined>;
  /** Fires on click or tap, and on Enter or Space. */
  onMuscleClick?: MuscleHandler<MouseEvent>;
};

export interface PngOptions {
  /** Width of the image in pixels. Default: the size of the source illustration. */
  width?: number;
  /** CSS color behind the body. Default transparent. */
  background?: string;
  /** Draw the selection. Default `true`. */
  includeSelection?: boolean;
}
