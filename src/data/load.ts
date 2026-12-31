import { bodyFor } from '../assets';
import { DEFAULT_BUILD } from '../core/constants';
import type { BodyBuild, BodyView, Gender, MuscleDefinition } from './types';

/** Explicitly tagged masks take precedence over shared masks with the same id. */
export function selectMuscles(
  gender: Gender,
  view: BodyView,
  build: BodyBuild,
  registry: MuscleDefinition[],
): MuscleDefinition[] {
  const masks = new Map<string, MuscleDefinition>();
  for (const m of registry) {
    if (m.gender !== gender || m.view !== view) continue;
    if (m.build === build || (m.build === undefined && !masks.has(m.id))) masks.set(m.id, m);
  }
  return [...masks.values()];
}

/** Fetch one view's masks. ESM caches the module, callers get a fresh array. */
export async function loadMuscles(
  gender: Gender,
  view: BodyView,
  build: BodyBuild = DEFAULT_BUILD,
): Promise<MuscleDefinition[]> {
  const { default: masks } = await bodyFor({ gender, view, build }).load();
  return [...masks];
}
