import type { BodyBuild, BodyView, Gender, MuscleDefinition } from '../data/types';
import { selectMuscles } from '../data/load';
import { bodyFor, defaultBody } from '../assets';
import {
  DEFAULT_BLEND_MODE,
  DEFAULT_BUILD,
  DEFAULT_COLOR,
  DEFAULT_GENDER,
  DEFAULT_HOVER_INTENSITY,
  DEFAULT_THEME,
  DEFAULT_VIEW,
  PX2MM,
  SVG_NS,
  VIEWBOX_HEIGHT,
  VIEWBOX_WIDTH,
  XLINK_NS,
} from './constants';
import type { MuscleEventTarget, MuscleMapOptions } from './types';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function cssDimension(value: number | string | undefined, fallback: string): string {
  if (value === undefined) return fallback;
  return typeof value === 'number' ? `${value}px` : value;
}

interface BodyBatch {
  loads: Promise<unknown>[];
  ready?: Promise<unknown>;
}

interface Selection {
  gender: Gender;
  build: BodyBuild;
  view: BodyView;
  src: string;
  registry?: MuscleDefinition[];
}

function resolveBody(options: MuscleMapOptions): Selection {
  const {
    gender = DEFAULT_GENDER, build = DEFAULT_BUILD, view = DEFAULT_VIEW,
    theme = DEFAULT_THEME, bodySrc, registry,
  } = options;
  const override = typeof bodySrc === 'string' ? bodySrc : bodySrc?.[view];
  const src = override ?? defaultBody(gender, view, theme, build);
  if (override && !registry) bodyFor({ gender, build, view });
  return { gender, build, view, src, registry };
}

function decodeImage(image: SVGImageElement, src: string): Promise<void> {
  // SVGImageElement.decode is newer than its HTML counterpart.
  const svg = image as SVGImageElement & { decode?: () => Promise<void> };
  image.setAttribute('href', src);
  image.setAttributeNS(XLINK_NS, 'xlink:href', src);
  if (svg.decode) return svg.decode();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`[MuscleMap] Could not load ${src}`));
  });
}

function sameMasks(a: Selection, b: Selection) {
  return a.gender === b.gender && a.view === b.view && a.build === b.build && a.registry === b.registry;
}

/**
 * Framework-agnostic muscle map engine.
 *
 * Renders a body image plus an overlay of muscle masks inside a single `<svg>`.
 * Each mask is a `<path>` filled with the highlight color and blended over the
 * image with `mix-blend-mode` (default `multiply`), so the red settles into the
 * grooves of the illustration and the muscle looks lit from within rather than
 * painted flat. Intensity is the path's opacity.
 *
 * The image and all masks share one `viewBox`, so sizing the `<svg>` scales
 * everything together; masks never need their own scale transform.
 */
export class MuscleMap {
  private readonly container: HTMLElement;
  private options: MuscleMapOptions;
  private requested: Selection;
  private displayed?: Selection;
  private pending = Promise.resolve();
  private failed = false;

  private svg!: SVGSVGElement;
  private image!: SVGImageElement;
  private layer!: SVGGElement;

  private readonly paths = new Map<string, SVGPathElement>();
  private readonly appliedOpacity = new Map<string, number>();
  private readonly appliedColor = new Map<string, string>();
  private currentById = new Map<string, MuscleDefinition>();
  private hoveredId: string | null = null;
  private holdHover = false;
  private destroyed = false;

  constructor(container: HTMLElement, options: MuscleMapOptions = {}) {
    if (!container) throw new Error('[MuscleMap] a container element is required');
    this.container = container;
    this.options = { ...options };
    this.requested = resolveBody(options);
    this.mount();
  }

  /** The root `<svg>` element. */
  get element(): SVGSVGElement {
    return this.svg;
  }

  /** Resolves when the current request has decoded its image and applied its masks. */
  get ready(): Promise<void> {
    return this.pending;
  }

  // --- public API ----------------------------------------------------------

  /**
   * Merge new options and apply the minimal DOM updates needed. Change detection
   * compares *resolved* values (option ?? default), so setting an option back to
   * `undefined` correctly reverts it to its default.
   */
  update(partial: Partial<MuscleMapOptions> = {}): void {
    if (this.destroyed) return;
    const next = { ...this.options, ...partial };
    this.applyUpdate(next, resolveBody(next));
  }

  /** Switch the bodies of related maps in one frame, e.g. front and back. */
  static updateTogether(maps: readonly MuscleMap[], partial: Partial<MuscleMapOptions>): void {
    // Resolve every selection first. An unavailable view must leave the set intact.
    const requests = [...new Set(maps)].filter(map => !map.destroyed).map(map => {
      const next = { ...map.options, ...partial };
      return { map, next, body: resolveBody(next) };
    });
    const batch: BodyBatch = { loads: [] };
    for (const { map, next, body } of requests) map.applyUpdate(next, body, batch);
  }

  private applyUpdate(next: MuscleMapOptions, body: Selection, batch?: BodyBatch): void {
    const prev = this.options;
    this.options = next;
    if (this.failed || !sameMasks(this.requested, body) || body.src !== this.requested.src) {
      this.requested = body;
      this.showBody(body, batch);
    } else if (batch) {
      batch.loads.push(this.pending);
    }

    // Styling and callbacks can change while a different body is in flight.
    // Always use the newest options, including when that request finishes.
    if (next.blendMode !== prev.blendMode) this.applyBlend();
    this.applyHighlights();
    if (
      next.hoverHighlight !== prev.hoverHighlight ||
      next.onMuscleEnter !== prev.onMuscleEnter ||
      next.onMuscleLeave !== prev.onMuscleLeave ||
      next.onMuscleClick !== prev.onMuscleClick
    ) this.applyCursor();
    if (next.width !== prev.width || next.height !== prev.height) this.applySize();
    if ((next.className ?? '') !== (prev.className ?? '')) this.applyClassName();
  }

  /** Remove the SVG and detach listeners. Fires a paired leave if still hovered. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearHovered();
    this.svg.removeEventListener('pointermove', this.resumeHover);
    this.svg.removeEventListener('pointerleave', this.resumeHover);
    this.layer.removeEventListener('pointerover', this.onPointerOver);
    this.layer.removeEventListener('pointerout', this.onPointerOut);
    this.layer.removeEventListener('click', this.onClick);
    this.svg.remove();
    this.paths.clear();
    this.appliedOpacity.clear();
  }

  // --- build ---------------------------------------------------------------

  private mount(): void {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.style.display = 'block';
    // Isolate so `mix-blend-mode` blends masks against the body image only,
    // never against whatever is painted behind the <svg> on the page.
    svg.style.isolation = 'isolate';
    svg.style.aspectRatio = `${VIEWBOX_WIDTH} / ${VIEWBOX_HEIGHT}`;

    const image = document.createElementNS(SVG_NS, 'image');
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(VIEWBOX_WIDTH));
    image.setAttribute('height', String(VIEWBOX_HEIGHT));
    image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.appendChild(image);

    const layer = document.createElementNS(SVG_NS, 'g');
    layer.setAttribute('class', 'mm-muscle-layer');
    svg.appendChild(layer);

    this.svg = svg;
    this.image = image;
    this.layer = layer;

    svg.addEventListener('pointermove', this.resumeHover);
    svg.addEventListener('pointerleave', this.resumeHover);
    layer.addEventListener('pointerover', this.onPointerOver);
    layer.addEventListener('pointerout', this.onPointerOut);
    layer.addEventListener('click', this.onClick);

    this.applyClassName();
    this.applySize();
    this.container.appendChild(svg);
    this.showBody(this.requested);
  }

  private showBody(body: Selection, batch?: BodyBatch): void {
    this.failed = false;
    const current = this.displayed;
    const changeImage = !current || body.src !== current.src;
    const changeMasks = !current || !sameMasks(body, current);
    if (!changeImage && !changeMasks) {
      // Returning to the visible body also invalidates a request still in flight.
      this.pending = Promise.resolve();
      return;
    }

    // Decode the replacement off screen. Swap the actual decoded SVG image
    // and its paths in one task so a frame can never mix two different bodies.
    const image = changeImage && current
      ? this.image.cloneNode(false) as SVGImageElement
      : this.image;
    const decoded = changeImage ? decodeImage(image, body.src) : undefined;
    const masks = !changeMasks ? undefined : body.registry
      ? selectMuscles(body.gender, body.view, body.build, body.registry)
      : bodyFor(body).load().then((module) => module.default);

    const commit = (definitions?: MuscleDefinition[]) => {
      if (this.destroyed || this.requested !== body) return;
      if (image !== this.image) {
        this.image.replaceWith(image);
        this.image = image;
      }
      this.displayed = body;
      if (definitions) this.renderPaths(definitions);
    };

    // Already supplied masks need no round trip when editing the same image.
    if (!batch && Array.isArray(masks) && !decoded) {
      this.pending = Promise.resolve();
      commit(masks);
      return;
    }
    const load = Promise.all([decoded, masks]);
    let ready = load;
    if (batch) {
      batch.loads.push(load);
      // Start waiting once every map has added its own image and mask request.
      batch.ready ??= Promise.resolve().then(() => Promise.all(batch.loads));
      ready = batch.ready.then(() => load);
    }
    this.pending = ready.then(([, definitions]) => {
      commit(definitions);
    }).catch((error: unknown) => {
      if (this.destroyed || this.requested !== body) return;
      this.failed = true;
      this.svg.dispatchEvent(new CustomEvent('musclemaperror', { bubbles: true, detail: { error } }));
      throw error;
    });
    // Declarative wrappers can listen for the DOM event without awaiting ready.
    void this.pending.catch(() => {});
  }

  private renderPaths(muscles: MuscleDefinition[]): void {
    const byId = new Map(muscles.map((m) => [m.id, m]));
    if (this.hoveredId && !byId.has(this.hoveredId)) this.clearHovered();
    for (const [id, path] of this.paths) {
      if (byId.has(id)) continue;
      path.remove();
      this.paths.delete(id);
      this.appliedOpacity.delete(id);
      this.appliedColor.delete(id);
    }
    this.currentById = byId;

    // WebKit can fire pointerout/over on a stationary pointer when the new
    // outline moves away. Keep the same muscle until the pointer moves again.
    this.holdHover = this.hoveredId !== null;

    // Keep an existing node under the pointer when only the outline changes.
    let index = 0;
    for (const muscle of muscles) {
      let path = this.paths.get(muscle.id);
      if (!path) {
        path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('data-muscle-id', muscle.id);
        this.paths.set(muscle.id, path);
      }
      path.setAttribute('d', muscle.d);
      const transform = offsetToTransform(muscle.offset);
      if (transform) path.setAttribute('transform', transform);
      else path.removeAttribute('transform');
      const sibling = this.layer.children.item(index++);
      if (sibling !== path) this.layer.insertBefore(path, sibling);
    }
    this.applyBlend();
    this.applyHighlights();
    this.applyCursor();
  }

  // --- granular appliers ---------------------------------------------------

  private applySize(): void {
    this.svg.style.width = cssDimension(this.options.width, '100%');
    this.svg.style.height = cssDimension(this.options.height, 'auto');
  }

  private applyClassName(): void {
    this.svg.setAttribute('class', this.options.className ?? '');
  }

  private applyBlend(): void {
    const blend = this.options.blendMode ?? DEFAULT_BLEND_MODE;
    for (const path of this.paths.values()) path.style.mixBlendMode = blend;
  }

  /**
   * `pointer` only makes sense if hovering/clicking a mask actually does
   * something: the built-in hover highlight is on, or the caller listens for
   * hover/click. Otherwise leave the cursor at its default.
   */
  private applyCursor(): void {
    const interactive =
      (this.options.hoverHighlight ?? true) ||
      !!this.options.onMuscleEnter ||
      !!this.options.onMuscleLeave ||
      !!this.options.onMuscleClick;
    const cursor = interactive ? 'pointer' : '';
    for (const path of this.paths.values()) path.style.cursor = cursor;
  }

  private applyHighlights(): void {
    const resolved = this.resolveHighlights();
    const globalColor = this.options.color ?? DEFAULT_COLOR;
    const hoverOn = this.options.hoverHighlight ?? true;
    const hoverIntensity = this.options.hoverIntensity ?? DEFAULT_HOVER_INTENSITY;

    const hoverColor = this.options.hoverColor;

    for (const [id, path] of this.paths) {
      const hit = resolved.get(id);
      const data = hit?.intensity ?? 0;
      const isHovered = hoverOn && this.hoveredId === id;
      const hover = isHovered ? hoverIntensity : 0;
      const intensity = clamp(Math.max(data, hover), 0, 100);
      this.setOpacity(id, path, intensity / 100);
      // Hovering can recolor the muscle (e.g. a distinct hover tint); otherwise
      // it keeps its own highlight color, falling back to the global color.
      const fill = isHovered && hoverColor ? hoverColor : (hit?.color ?? globalColor);
      this.setFill(id, path, fill);
    }
  }

  private setOpacity(id: string, path: SVGPathElement, opacity: number): void {
    if (this.appliedOpacity.get(id) === opacity) return;
    path.style.opacity = String(opacity);
    this.appliedOpacity.set(id, opacity);
  }

  private setFill(id: string, path: SVGPathElement, color: string): void {
    if (this.appliedColor.get(id) === color) return;
    path.setAttribute('fill', color);
    this.appliedColor.set(id, color);
  }

  /**
   * Collapse the `highlights` option into a per-mask intensity + color, resolving
   * `group` targets to every matching mask in the current gender + view. Duplicate
   * hits merge by max intensity; the strongest contributor's color wins (and a
   * color is never dropped in favor of none).
   */
  private resolveHighlights(): Map<string, { intensity: number; color?: string }> {
    const out = new Map<string, { intensity: number; color?: string }>();
    const byGroup = new Map<string, string[]>();
    for (const m of this.currentById.values()) {
      const arr = byGroup.get(m.group) ?? [];
      arr.push(m.id);
      byGroup.set(m.group, arr);
    }
    const apply = (id: string, intensity: number, color?: string) => {
      const prev = out.get(id);
      if (!prev) {
        out.set(id, { intensity, color });
      } else if (intensity > prev.intensity) {
        out.set(id, { intensity, color: color ?? prev.color });
      } else if (color && !prev.color) {
        prev.color = color;
      }
    };
    for (const h of this.options.highlights ?? []) {
      if (h.id && this.currentById.has(h.id)) apply(h.id, h.intensity, h.color);
      if (h.group) for (const id of byGroup.get(h.group) ?? []) apply(id, h.intensity, h.color);
    }
    return out;
  }

  private muscleTarget(id: string): MuscleEventTarget {
    const m = this.currentById.get(id);
    return { id, group: m?.group ?? '', name: m?.name ?? '' };
  }

  // --- events --------------------------------------------------------------

  /** Clear hover state, firing a paired onMuscleLeave if one was active. */
  private clearHovered(event?: MouseEvent): void {
    if (this.hoveredId === null) return;
    const prev = this.hoveredId;
    this.hoveredId = null;
    this.options.onMuscleLeave?.(this.muscleTarget(prev), event);
  }

  private setHovered(id: string | null, event?: MouseEvent): void {
    if (id === this.hoveredId) return;
    const prev = this.hoveredId;
    this.hoveredId = id;
    if (prev !== null) this.options.onMuscleLeave?.(this.muscleTarget(prev), event);
    if (id !== null) this.options.onMuscleEnter?.(this.muscleTarget(id), event);
    if (this.options.hoverHighlight ?? true) this.applyHighlights();
  }

  private readonly resumeHover = (event: PointerEvent): void => {
    if (!this.holdHover) return;
    this.holdHover = false;
    const target = event.target as Element;
    this.setHovered(target.getAttribute('data-muscle-id'), event);
  };

  private readonly onPointerOver = (event: PointerEvent): void => {
    if (this.holdHover) return;
    const el = (event.target as Element | null)?.closest('[data-muscle-id]');
    const id = el?.getAttribute('data-muscle-id') ?? null;
    if (id && id !== this.hoveredId) this.setHovered(id, event);
  };

  private readonly onPointerOut = (event: PointerEvent): void => {
    if (this.holdHover) return;
    const related = event.relatedTarget as Element | null;
    const stillOnMuscle = related && related.closest && related.closest('[data-muscle-id]');
    if (!stillOnMuscle) this.setHovered(null, event);
  };

  private readonly onClick = (event: MouseEvent): void => {
    const el = (event.target as Element | null)?.closest('[data-muscle-id]');
    const id = el?.getAttribute('data-muscle-id');
    if (id) this.options.onMuscleClick?.(this.muscleTarget(id), event);
  };
}

function offsetToTransform(offset: MuscleDefinition['offset']): string | null {
  if (!offset || (!offset.x && !offset.y)) return null;
  return `translate(${offset.x * PX2MM} ${offset.y * PX2MM})`;
}
