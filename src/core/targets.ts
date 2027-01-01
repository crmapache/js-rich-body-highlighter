import { MUSCLE_GROUPS } from '../data/groups';
import { sidesOf, type SidePaths } from '../data/sides';
import type { BodyView, MuscleDefinition, MuscleSide } from '../data/types';
import type { Labels, MuscleTarget, Side, TargetBy } from './types';

/** One mask on one view. */
export interface Area {
  view: BodyView;
  mask: MuscleDefinition;
  /** Both halves, when the mask is a known pair. */
  halves?: SidePaths;
}

/** Everything that hovers, focuses and selects together. */
export interface Unit {
  key: string;
  target: MuscleTarget;
  side: MuscleSide;
  areas: Area[];
}

export const SIDES: readonly Side[] = ['left', 'right'];

/** Identity of a target, independent of property order and of object identity. */
export function targetKey(target: MuscleTarget): string {
  const kind = target.id === undefined ? 'group' : 'id';
  return `${kind} ${target.side ?? 'both'} ${target.id ?? target.group}`;
}

export function copyTarget({ id, group, side }: MuscleTarget): MuscleTarget {
  const target = id === undefined ? { group: group! } : { id };
  return side ? { ...target, side } : target;
}

export const isSided = (by: TargetBy): boolean => by.endsWith('-side');

/** The unit a mask belongs to. `side` is the half in question, or null for the whole mask. */
export function targetOf({ mask, halves }: Area, side: MuscleSide, by: TargetBy): MuscleTarget {
  // A custom mask without a group can only be reached by its id.
  const target = by.startsWith('id') || !mask.group ? { id: mask.id } : { group: mask.group };
  const known = halves ? side : mask.side;
  return isSided(by) && known ? { ...target, side: known } : target;
}

type Query = { id?: string; group?: string; side?: Side };

/** Id and group are a union, as they have been since 0.1.0. */
export function namesMask(query: Query, mask: MuscleDefinition): boolean {
  return (!!query.id && query.id === mask.id) || (!!query.group && query.group === mask.group);
}

/** Does the query reach any part of this mask? An unmarked mask has no sides to match. */
export function touches(query: Query, area: Area, side: MuscleSide): boolean {
  if (!namesMask(query, area.mask)) return false;
  if (!query.side) return true;
  const known = area.halves ? side : area.mask.side;
  return known ? known === query.side : !!area.halves;
}

export function createAreas(view: BodyView, masks: readonly MuscleDefinition[]): Area[] {
  return masks.map((mask) => ({ view, mask, halves: sidesOf(mask) }));
}

/** Units in keyboard order: head to toe by group, sides from left to right on the screen. */
export function createUnits(areas: readonly Area[], by: TargetBy): Map<string, Unit> {
  const rank = ({ mask }: Area) => {
    const index = MUSCLE_GROUPS.indexOf(mask.group);
    return index < 0 ? MUSCLE_GROUPS.length : index;
  };
  const units = new Map<string, Unit>();
  for (const area of [...areas].sort((a, b) => rank(a) - rank(b))) {
    const onScreen: MuscleSide[] = area.view === 'front' ? ['right', 'left'] : ['left', 'right'];
    for (const side of isSided(by) && area.halves ? onScreen : [null]) {
      const target = targetOf(area, side, by);
      const key = targetKey(target);
      const unit = units.get(key);
      if (unit) unit.areas.push(area);
      else units.set(key, { key, target, side: target.side ?? null, areas: [area] });
    }
  }
  return units;
}

/**
 * Keep the entries that fit `targetBy`, once each. `groupless` are ids of custom
 * masks without a group: they have no other address in the group modes.
 */
export function normalizeTargets(
  list: readonly MuscleTarget[],
  by: TargetBy,
  single: boolean,
  groupless: ReadonlySet<string>,
): MuscleTarget[] {
  const kept = new Map<string, MuscleTarget>();
  for (const entry of list) {
    const byId = typeof entry?.id === 'string' && entry.id !== '';
    const byGroup = typeof entry?.group === 'string' && entry.group !== '';
    if (byId === byGroup) continue;
    if (byId !== by.startsWith('id') && !groupless.has(entry.id ?? '')) continue;
    if (entry.side && (!isSided(by) || !SIDES.includes(entry.side))) continue;
    const target = copyTarget(entry);
    const key = targetKey(target);
    if (!kept.has(key)) kept.set(key, target);
    if (single) break;
  }
  return [...kept.values()];
}

/** Identity of a pair, whichever side the target names. */
export const pairKey = (target: MuscleTarget): string => targetKey({ ...target, side: undefined });

/** As in `highlights`, an entry without a side stands for both of them. */
export function includesTarget(selection: ReadonlyMap<string, MuscleTarget>, target: MuscleTarget): boolean {
  return selection.has(targetKey(target)) || (!!target.side && selection.has(pairKey(target)));
}

/** The selection after a click on a target. */
export function toggleTarget(
  selection: ReadonlyMap<string, MuscleTarget>,
  target: MuscleTarget,
  single: boolean,
): MuscleTarget[] {
  const on = !includesTarget(selection, target);
  const next = new Map<string, MuscleTarget>();
  const add = (entry: MuscleTarget) => next.set(targetKey(entry), entry);
  for (const entry of single ? [] : selection.values()) {
    if (targetKey(entry) === targetKey(target)) continue;
    // Taking one side out of a pair leaves the other.
    if (!on && target.side && !entry.side && targetKey(entry) === pairKey(target)) {
      add({ ...entry, side: target.side === 'left' ? 'right' : 'left' });
    } else {
      add(entry);
    }
  }
  if (on) add(copyTarget(target));
  return [...next.values()];
}

function lookup(names: Readonly<Record<string, string>> | undefined, key: string): string {
  // Ids are free-form, so "constructor" must not find a method of Object.
  const name = names && Object.prototype.hasOwnProperty.call(names, key) ? names[key] : '';
  return typeof name === 'string' ? name.trim() : '';
}

/** `Upper back`, or `Biceps, left` when the target has a side. */
export function nameOf(target: MuscleTarget, mask: MuscleDefinition, labels: Labels = {}): string {
  const group = mask.group ?? '';
  const readable = group.charAt(0).toUpperCase() + group.slice(1).replace(/_/g, ' ');
  const name = target.id === undefined
    ? lookup(labels.groups, group) || readable
    : lookup(labels.ids, mask.id) || lookup(labels.groups, group) || mask.name || readable || mask.id;
  return target.side ? `${name}, ${lookup(labels.sides, target.side) || target.side}` : name;
}
