import type { BodyBuild, BodyView, Gender, Theme } from '../data/types';
import { DEFAULT_BUILD } from '../core/constants';
import { catalog } from './catalog.generated';

type Selection = { gender: Gender; view: BodyView; build: BodyBuild };

const bodies: Record<string, string> = {};
for (const theme of ['light', 'dark'] as const) {
  for (const body of catalog) {
    if (body.build === DEFAULT_BUILD) {
      bodies[`${body.gender}-${body.view}-${theme}`] = body[theme];
    }
  }
}

/** Legacy 0.2.0 URLs for mesomorphs only. Use defaultBody for any build. */
export const DEFAULT_BODIES: Readonly<Record<string, string>> = bodies;

/** Ready builds for a gender, in display order. */
export function availableBuilds(gender: Gender): BodyBuild[] {
  return catalog.filter((b) => b.gender === gender && b.view === 'front').map((b) => b.build);
}

export function bodyFor({ gender, view, build }: Selection) {
  const entry = catalog.find((b) => b.gender === gender && b.view === view && b.build === build);
  if (!entry) throw new RangeError(`[MuscleMap] No body available for ${gender} ${view} ${build}`);
  return entry;
}

/** Resolve a bundled body image. An unavailable body must never show someone else. */
export function defaultBody(
  gender: Gender,
  view: BodyView,
  theme: Theme,
  build: BodyBuild = DEFAULT_BUILD,
): string {
  if (theme !== 'light' && theme !== 'dark') throw new RangeError(`[MuscleMap] Unknown theme ${theme}`);
  return bodyFor({ gender, view, build })[theme];
}
