import type { MuscleSide } from '../data/types';
import { DEFAULT_COLOR, DEFAULT_HOVER_INTENSITY, DEFAULT_SELECTED_OUTLINE } from './constants';
import type { Compiled } from './options';
import { namesMask, type Area } from './targets';
import type { Highlight, MapOptions } from './types';

const percent = (value: number) => Math.min(100, Math.max(0, value));

/** What `highlights` ask for on one half of a mask, before any interaction. */
export interface Data {
  intensity: number;
  color?: string;
  outline?: string;
}

/**
 * Duplicate hits merge by max intensity; the strongest contributor's color wins
 * (and a color is never dropped in favor of none).
 */
function merge(hits: readonly Highlight[]): Data | undefined {
  let out: Data | undefined;
  let outline: string | undefined;
  for (const hit of hits) {
    outline = hit.outline ?? outline;
    const intensity = Number(hit.intensity);
    if (!Number.isFinite(intensity)) continue;
    if (!out) out = { intensity, color: hit.color };
    else if (intensity > out.intensity) out = { intensity, color: hit.color ?? out.color };
    else if (hit.color && !out.color) out.color = hit.color;
  }
  return out || outline ? { intensity: 0, ...out, outline } : undefined;
}

/** An entry that names a side describes that side alone, so it replaces the general one. */
export function readData(highlights: readonly Highlight[], area: Area, side: MuscleSide): Data {
  const known = area.halves ? side : area.mask.side;
  const hits = highlights.filter((h) => namesMask(h, area.mask));
  const general = merge(hits.filter((h) => !h.side));
  const sided = known ? merge(hits.filter((h) => h.side === known)) : undefined;
  const measured = sided && hits.some((h) => h.side === known && Number.isFinite(Number(h.intensity)));
  return {
    intensity: percent((measured ? sided.intensity : general?.intensity) ?? 0),
    color: sided?.color ?? general?.color,
    outline: sided?.outline ?? general?.outline,
  };
}

export interface Paint {
  color: string;
  opacity: number;
  /** Undefined when there is nothing to draw. */
  outline?: string;
}

/** Final look of a piece: data first, then selection, then hover on top. */
export function resolvePaint(
  data: Data,
  options: MapOptions,
  compiled: Compiled,
  state: { selected: boolean; hovered: boolean },
): Paint {
  const hover = state.hovered && (options.hoverHighlight ?? true);
  const scaled = compiled.scale && data.intensity > 0;
  let color = data.color || (scaled && compiled.scale!(data.intensity)) || (options.color ?? DEFAULT_COLOR);
  let strength = scaled ? 100 : data.intensity;
  let outline = data.outline ?? options.outline;

  if (hover) outline = options.hoverOutline ?? outline;
  if (state.selected) {
    color = options.selectedColor ?? color;
    strength = compiled.selectedIntensity ?? strength;
    outline = options.selectedOutline ?? DEFAULT_SELECTED_OUTLINE;
  }
  if (hover) {
    // Hovering can recolor the muscle (e.g. a distinct hover tint); otherwise
    // it keeps its own highlight color, falling back to the global color.
    color = options.hoverColor || color;
    const intensity = Number(options.hoverIntensity ?? DEFAULT_HOVER_INTENSITY);
    strength = Math.max(strength, percent(Number.isFinite(intensity) ? intensity : DEFAULT_HOVER_INTENSITY));
  }
  return {
    color,
    opacity: strength / 100,
    outline: outline && outline !== 'none' && compiled.outlineWidth > 0 ? outline : undefined,
  };
}
