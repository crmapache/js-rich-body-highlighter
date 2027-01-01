import type { ColorScale, ColorStops } from './types';

const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

function channels(hex: string): number[] {
  const digits = hex.slice(1);
  const pairs = digits.length < 5 ? [...digits].map((d) => d + d) : digits.match(/../g)!;
  const [r, g, b, a = 255] = pairs.map((pair) => parseInt(pair, 16));
  return [r!, g!, b!, a];
}

function mix(from: string, to: string, t: number): string {
  if (t <= 0) return from;
  if (t >= 1) return to;
  // Named colors and variables are left to the browser. Hex works everywhere,
  // a server included.
  if (!HEX.test(from) || !HEX.test(to)) {
    return `color-mix(in srgb, ${to} ${+(t * 100).toFixed(2)}%, ${from})`;
  }
  const a = channels(from);
  const b = channels(to);
  const mixed = a.map((value, i) => Math.round(value + (b[i]! - value) * t));
  if (mixed[3] === 255) mixed.pop();
  return '#' + mixed.map((value) => value.toString(16).padStart(2, '0')).join('');
}

/**
 * A color for any value, shared by the map and a legend next to it.
 *
 * Takes colors spread evenly from 0 to 100, or `[value, color]` stops in the
 * units of your data. Values beyond the ends get the color of that end.
 * `'step'` switches colors at each stop instead of blending them.
 */
export function createColorScale(
  palette: readonly string[] | ColorStops,
  mode: 'linear' | 'step' = 'linear',
): ColorScale {
  if (!Array.isArray(palette) || !palette.length) {
    throw new RangeError('[MuscleMap] A color scale needs at least one color');
  }
  if (mode !== 'linear' && mode !== 'step') throw new RangeError(`[MuscleMap] Unknown color scale mode ${mode}`);
  const even = typeof palette[0] === 'string';
  // Steps share the range equally. A gradient starts and ends on a color.
  const share = 100 / (mode === 'step' ? palette.length : Math.max(1, palette.length - 1));
  const stops = (palette as readonly unknown[]).map((entry, i) => {
    const [at, color] = even ? [i * share, entry] : Array.isArray(entry) ? entry : [];
    if (!Number.isFinite(at) || typeof color !== 'string' || !color) {
      throw new TypeError('[MuscleMap] Expected colors, or [value, color] stops');
    }
    return [at, color] as const;
  });
  if (stops.some(([at], i) => i > 0 && at <= stops[i - 1]![0])) {
    throw new RangeError('[MuscleMap] Color stops must go up');
  }

  return (value) => {
    let i = 0;
    while (i < stops.length - 1 && value >= stops[i + 1]![0]) i++;
    const [at, color] = stops[i]!;
    const next = stops[i + 1];
    if (mode === 'step' || !next) return color;
    return mix(color, next[1], (value - at) / (next[0] - at));
  };
}
