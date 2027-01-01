import { bodyFor, defaultBody } from '../assets';
import { selectMuscles } from '../data/load';
import { sidesOf } from '../data/sides';
import type { BodyBuild, BodyView, Gender, MuscleDefinition } from '../data/types';
import { DEFAULT_BUILD, DEFAULT_GENDER, DEFAULT_THEME, DEFAULT_VIEW, XLINK_NS } from './constants';
import type { MapOptions } from './types';

/** The exact pictures and masks an update asks for. */
export interface Body {
  gender: Gender;
  build: BodyBuild;
  views: readonly BodyView[];
  src: Partial<Record<BodyView, string>>;
  /** Copied, so editing the array in place still counts as a change. */
  registry?: MuscleDefinition[];
}

/** What has to be swapped on a view. Anything missing is already on screen. */
export type Pieces = Partial<Record<BodyView, { image?: SVGImageElement; masks?: MuscleDefinition[] }>>;

export function resolveBody(options: MapOptions, prefersDark: () => boolean): Body {
  const { gender = DEFAULT_GENDER, build = DEFAULT_BUILD, view = DEFAULT_VIEW, bodySrc, registry } = options;
  const theme = options.theme === 'auto' ? (prefersDark() ? 'dark' : 'light') : options.theme ?? DEFAULT_THEME;
  const views: BodyView[] = view === 'both' ? ['front', 'back'] : [view];
  if (view === 'both' && typeof bodySrc === 'string') {
    throw new TypeError("[MuscleMap] view: 'both' needs bodySrc as { front, back }, one image cannot be both");
  }
  const src: Body['src'] = {};
  for (const side of views) {
    const override = typeof bodySrc === 'string' ? bodySrc : bodySrc?.[side];
    src[side] = override ?? defaultBody(gender, side, theme, build);
    // An image of your own still needs masks that exist.
    if (override && !registry) bodyFor({ gender, build, view: side });
  }
  // Half-finished records from plain JavaScript are skipped rather than drawn wrong.
  const usable = registry?.filter((m) => m && m.id && m.d).map((m) => ({ ...m, offset: m.offset && { ...m.offset } }));
  return { gender, build, views, src, registry: usable };
}

const FIELDS = ['id', 'group', 'name', 'gender', 'build', 'view', 'side', 'd'] as const;

function sameMasks(a: Body, b: Body): boolean {
  if (a.gender !== b.gender || a.build !== b.build) return false;
  if (!a.registry || !b.registry) return a.registry === b.registry;
  return a.registry.length === b.registry.length && a.registry.every((mask, i) => {
    const other = b.registry![i]!;
    return FIELDS.every((key) => mask[key] === other[key]) &&
      mask.offset?.x === other.offset?.x && mask.offset?.y === other.offset?.y &&
      sidesOf(mask)?.left === sidesOf(other)?.left && sidesOf(mask)?.right === sidesOf(other)?.right;
  });
}

export function sameBody(a: Body, b: Body): boolean {
  return a.views.length === b.views.length && a.views.every((view) => a.src[view] === b.src[view] && b.src[view]) &&
    sameMasks(a, b);
}

export function setImage(image: SVGImageElement, src: string): void {
  image.setAttribute('href', src);
  image.setAttributeNS(XLINK_NS, 'xlink:href', src);
}

function decodeImage(image: SVGImageElement, src: string): Promise<void> {
  // SVGImageElement.decode is newer than its HTML counterpart.
  const svg = image as SVGImageElement & { decode?: () => Promise<void> };
  setImage(image, src);
  if (svg.decode) return svg.decode();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`[MuscleMap] Could not load ${src}`));
  });
}

/**
 * Collect everything that differs from the body on screen. Replacement images
 * are decoded off screen, so a frame can never mix two different bodies.
 * Returns the pieces at once when nothing has to be fetched.
 */
export function fetchBody(
  body: Body,
  current: Body | undefined,
  imageFor: (view: BodyView) => SVGImageElement,
): Pieces | Promise<Pieces> {
  const pieces: Pieces = {};
  const loads: Promise<unknown>[] = [];
  const masksStay = current && sameMasks(body, current);
  for (const view of body.views) {
    const piece: NonNullable<Pieces[BodyView]> = pieces[view] = {};
    const src = body.src[view]!;
    if (current?.src[view] !== src) {
      piece.image = imageFor(view);
      loads.push(decodeImage(piece.image, src));
    }
    if (masksStay && current.src[view]) continue;
    if (body.registry) {
      piece.masks = selectMuscles(body.gender, view, body.build, body.registry);
    } else {
      loads.push(bodyFor({ ...body, view }).load().then((module) => { piece.masks = module.default; }));
    }
  }
  return loads.length ? Promise.all(loads).then(() => pieces) : pieces;
}
