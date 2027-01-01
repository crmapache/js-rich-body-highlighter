import type { BodyView, MuscleSide } from '../data/types';
import { fetchBody, resolveBody, sameBody, setImage, type Body, type Pieces } from './body';
import { createMeasure } from './frame';
import { BODY_KEYS, compile, passive, selectByOf, targetByOf, type Compiled } from './options';
import type { Drawing } from './png';
import { Scene, setAttribute, type Piece } from './scene';
import {
  copyTarget, createAreas, includesTarget, nameOf, normalizeTargets, targetKey, toggleTarget, type Unit,
} from './targets';
import { Tooltip } from './tooltip';
import type {
  MapOptions, MuscleEventTarget, MuscleInfo, MuscleState, MuscleTarget, PngOptions, SelectionChange, Side, TargetEntry,
} from './types';

/** A muscle in use, and the half of it a tooltip should point at. */
interface Spot {
  hit: string;
  half: MuscleSide;
}

/** Somebody waiting for the body that is still loading. */
interface Waiter {
  ready: () => void;
  cancel: (error: unknown) => void;
}

interface Prepared {
  body: Body;
  compiled: Compiled;
}

/** Maps whose bodies arrive, or fail, together. */
interface Flight {
  members: { map: MuscleMap; body: Body; load: Promise<Pieces> }[];
  /** Resolves with the maps that could not show their body. */
  landed?: Promise<{ failed: ReadonlySet<MuscleMap>; error?: unknown }>;
}

const DARK = '(prefers-color-scheme: dark)';
const CALM = '(prefers-reduced-motion: reduce)';
/** More muscles than this cannot follow each other in one go. Stops handlers that chase each other. */
const MAX_ROUNDS = 200;

let instances = 0;

const cssDimension = (value: number | string | undefined, fallback: string): string =>
  typeof value === 'number' ? `${value}px` : value ?? fallback;

const prefers = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;

/** An error in a handler of the app must not stop the map halfway through a change. */
function call<A extends unknown[]>(handler: ((...args: A) => unknown) | undefined, ...args: A): void {
  try {
    handler?.(...args);
  } catch (error) {
    queueMicrotask(() => { throw error; });
  }
}

const sameSpot = (a: Spot | undefined, b: Spot | undefined): boolean => a?.hit === b?.hit && a?.half === b?.half;

const aborted = (reason: string) => new DOMException(`[MuscleMap] ${reason}`, 'AbortError');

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
 *
 * Every change runs in two steps. First the map gets its own state and the SVG
 * in order without calling the app. Then `settle` reports what happened.
 */
export class MuscleMap {
  private readonly container: HTMLElement;
  private readonly uid = `mm-${(++instances).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  private readonly scene: Scene;
  private options: MapOptions;
  private compiled: Compiled;

  private requested: Body;
  private displayed?: Body;
  private load?: Promise<Pieces>;
  private pending = Promise.resolve();
  private failed?: { error: unknown };
  private waiters: Waiter[] = [];
  /** A body that was just put in place and still has to be drawn. */
  private arrived?: Body;
  private destroyed = false;
  /** Ends with the map, and all its listeners with it, even in the middle of an event. */
  private readonly life = new AbortController();

  /** The selection of a map nobody else controls, and the kind of targets in it. */
  private own: MuscleTarget[] = [];
  private ownBy = selectByOf({});
  private pristine = true;
  private selected = new Map<string, MuscleTarget>();
  /** Goes up with every change or proposal, so a click can tell it came too late. */
  private revision = 0;

  private pointer?: Spot;
  private pointerType = '';
  private holdHover = false;
  /** The unit with visible keyboard focus. A click moves the focus too, but shows no ring. */
  private focused?: string;
  private roving?: string;
  private space?: string;
  private byKeyboard = false;
  private focusAt?: { key: string; index: number };
  private lastInput: 'pointer' | 'focus' = 'pointer';

  /** True while the SVG is being changed. Nothing of the app runs in that time. */
  private rendering = false;
  private settling = false;
  /** The one muscle enter was last called for. */
  private announced?: { hit: string; muscle: MuscleEventTarget; info: MuscleInfo };
  private readonly reported = new Set<string>();

  private tooltip?: Tooltip;
  private tapped?: Spot;
  private tooltipAt?: Spot;
  private dismissed?: Spot;
  private leaving = false;
  private readonly media = new Map<string, MediaQueryList>();

  constructor(container: HTMLElement, options: MapOptions = {}) {
    if (!container) throw new Error('[MuscleMap] a container element is required');
    this.container = container;
    this.options = { ...options };
    const { body, compiled } = this.prepare(this.options);
    this.requested = body;
    this.compiled = compiled;
    this.carrySelection(this.options);
    this.scene = new Scene(container, createMeasure(container.ownerDocument), this.uid);
    this.listen();
    this.showBody(body);
    this.watchMedia();
    this.render();
    container.appendChild(this.element);
  }

  /** The root `<svg>` element. */
  get element(): SVGSVGElement {
    return this.scene.svg;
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
   *
   * After a failed load, calling it without arguments or with any option of the
   * body tries again.
   */
  update(partial?: Partial<MapOptions>): void {
    this.apply(partial, !partial || BODY_KEYS.some((key) => key in partial));
  }

  /**
   * `update` for wrappers, which decide themselves whether a failed body is worth
   * another attempt. A parent that renders again is not a reason.
   *
   * @internal
   */
  apply(partial: Partial<MapOptions> | undefined, retry: boolean): void {
    if (this.destroyed) return;
    const next = { ...this.options, ...partial };
    this.accept(next, this.prepare(next), retry);
    this.settle();
  }

  /** Switch the bodies of related maps in one frame, e.g. front and back. */
  static updateTogether(maps: readonly MuscleMap[], partial: Partial<MapOptions>): void {
    // Resolve every selection first. An unavailable view must leave the set intact.
    const requests = [...new Set(maps)].filter((map) => !map.destroyed).map((map) => {
      const next = { ...map.options, ...partial };
      return { map, next, prepared: map.prepare(next) };
    });
    const flight: Flight = { members: [] };
    const retry = BODY_KEYS.some((key) => key in partial);
    for (const { map, next, prepared } of requests) map.accept(next, prepared, retry, flight);
    // Handlers may update the maps again, so they wait until all maps agree.
    for (const { map } of requests) map.settle();
  }

  /** The current selection, including muscles this view does not show. */
  getSelection(): readonly MuscleTarget[] {
    return [...this.selected.values()].map(copyTarget);
  }

  /** Select nothing. With `selected` set, this only asks for it through `onSelectionChange`. */
  clearSelection(): void {
    if (!this.destroyed && this.selected.size) this.propose([], { target: null, selected: false });
  }

  /** Everything that can be hovered or selected right now, in keyboard order. */
  getTargets(): readonly TargetEntry[] {
    if (this.destroyed) return [];
    return [...this.scene.units.values()].flatMap((unit) => {
      const piece = this.scene.representative(unit);
      return piece ? [{
        target: copyTarget(unit.target),
        label: this.describe(piece).label,
        selected: this.isSelected(unit),
        disabled: this.scene.isDisabled(unit),
        element: piece.path,
      }] : [];
    });
  }

  /**
   * The map as it looks on screen, as a PNG. Hover, focus and the tooltip are
   * left out. Rejects when an image comes from a server without CORS headers.
   */
  async exportPng(options: PngOptions = {}): Promise<Blob> {
    const { width, background, includeSelection = true } = options;
    if (width !== undefined && !(Number.isInteger(width) && width > 0)) {
      throw new RangeError('[MuscleMap] PNG width must be a whole number of pixels');
    }
    // Taken the moment the body is on screen. What happens next is not in the picture.
    const drawing = await new Promise<Drawing>((resolve, cancel) => {
      const ready = () => {
        const isSelected = (unit: Unit) => includeSelection && this.isSelected(unit);
        try {
          resolve(this.scene.snapshot(this.options, this.compiled, isSelected, background));
        } catch (error) {
          cancel(error);
        }
      };
      if (this.destroyed) cancel(aborted('The map was destroyed'));
      else if (this.failed) cancel(this.failed.error);
      else if (this.requested === this.displayed) ready();
      else this.waiters.push({ ready, cancel });
    });
    const { renderPng } = await import('./png');
    return renderPng(drawing, width);
  }

  /** Remove the SVG and detach listeners. Fires a paired leave if still hovered. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.life.abort();
    this.settle();
    this.tooltip?.hide();
    this.cancelWaiters(aborted('The map was destroyed'));
    for (const list of this.media.values()) list.removeEventListener('change', this.onMedia);
    this.media.clear();
    this.element.remove();
  }

  // --- options -------------------------------------------------------------

  /** Throws before anything changes, so a bad update leaves the map as it was. */
  private prepare(options: MapOptions): Prepared {
    const compiled = compile(options);
    const { scale } = compiled;
    if (scale) compiled.scale = (intensity) => this.ask(() => scale(intensity), '');
    return { compiled, body: resolveBody(options, () => prefers(DARK)) };
  }

  /** Take over new options and draw them. Nothing of the app is called, `settle` does that. */
  private accept(next: MapOptions, { body, compiled }: Prepared, retry: boolean, flight?: Flight): void {
    const prev = this.options;
    this.options = next;
    this.compiled = compiled;
    this.carrySelection(prev);

    if ((retry && this.failed) || !sameBody(this.requested, body)) {
      this.requested = body;
      this.showBody(body, flight);
    } else if (flight && this.load) {
      // Already on its way alone. A new revision makes it wait for the others.
      this.requested = { ...body };
      this.showBody(this.requested, flight, this.load);
    }

    // Styling and callbacks can change while a different body is in flight.
    // Always use the newest options, including when that request finishes.
    this.watchMedia();
    this.render();
  }

  /** Run a function of the app that only computes something. A mistake in it costs that value, not the map. */
  private ask<T>(compute: () => T, fallback: T): T {
    try {
      return compute();
    } catch (error) {
      // It is asked again on every render, and one report is enough.
      if (!this.reported.has(String(error))) queueMicrotask(() => { throw error; });
      this.reported.add(String(error));
      return fallback;
    }
  }

  /** Re-render when the system switches themes or asks for less motion. */
  private watchMedia(): void {
    const needed = [
      this.options.theme === 'auto' && DARK,
      this.compiled.transitionDuration > 0 && CALM,
    ];
    for (const query of [DARK, CALM]) {
      const list = this.media.get(query);
      if (needed.includes(query) === !!list || typeof matchMedia !== 'function') continue;
      if (list) {
        list.removeEventListener('change', this.onMedia);
        this.media.delete(query);
      } else {
        const added = matchMedia(query);
        added.addEventListener('change', this.onMedia);
        this.media.set(query, added);
      }
    }
  }

  private readonly onMedia = (): void => this.apply({}, false);

  // --- body ----------------------------------------------------------------

  private listen(): void {
    const on = <E extends Event>(target: Element, type: string, handler: (event: E) => void) =>
      target.addEventListener(type, handler as EventListener, { signal: this.life.signal });
    const svg = this.element;
    on(svg, 'pointermove', this.resumeHover);
    on(svg, 'pointerleave', this.resumeHover);
    on(svg, 'pointerover', this.onPointerOver);
    on(svg, 'pointerout', this.onPointerOut);
    on(svg, 'pointerdown', this.onPointerDown);
    on(svg, 'click', this.onClick);
    on(svg, 'keydown', this.onKeyDown);
    on(svg, 'keyup', this.onKeyUp);
    // Chromium puts an <svg> that listens for focus into the tab order itself.
    on(this.container, 'focusin', this.onFocusIn);
    on(this.container, 'focusout', this.onFocusOut);
  }

  private cancelWaiters(error: unknown): void {
    for (const waiter of this.waiters.splice(0)) waiter.cancel(error);
  }

  private showBody(body: Body, flight?: Flight, started?: Promise<Pieces>): void {
    this.failed = undefined;
    this.load = undefined;
    if (!started) this.cancelWaiters(aborted('The body changed before the image was taken'));
    const current = this.displayed;
    if (!started && current && sameBody(body, current)) {
      // Returning to the visible body also invalidates a request still in flight.
      this.displayed = body;
      this.pending = Promise.resolve();
      return;
    }
    // Nothing to protect yet: let the first picture appear as soon as it loads.
    // Two of them have to come together, so a picture already on its way goes.
    const direct = !current && body.views.length === 1;
    if (!current) {
      if (!direct) this.scene.setViews([]);
      this.scene.setViews(body.views);
    }
    const pieces = started ?? fetchBody(body, current, (view) =>
      (direct ? this.scene.panes.get(view)!.image : this.scene.createImage()));

    // Already supplied masks need no round trip when editing the same image.
    if (!flight && !(pieces instanceof Promise)) {
      this.pending = Promise.resolve();
      this.commit(body, pieces);
      return;
    }
    this.load = Promise.resolve(pieces);
    const shared = flight ?? { members: [] };
    shared.members.push({ map: this, body, load: this.load });
    shared.landed ??= MuscleMap.land(shared);
    this.pending = shared.landed.then(({ failed, error }) => {
      if (failed.has(this)) throw error;
    });
    // Declarative wrappers can listen for the DOM event without awaiting ready.
    void this.pending.catch(() => {});
  }

  /** Put all bodies on screen, and only then tell the app about any of them. */
  private static async land({ members }: Flight): NonNullable<Flight['landed']> {
    // Every map of the group adds its own request first.
    await null;
    const isCurrent = ({ map, body }: Flight['members'][number]) => !map.destroyed && map.requested === body;
    let pieces: Pieces[];
    try {
      pieces = await Promise.all(members.map(({ load }) => load));
    } catch (error) {
      const failed = members.filter(isCurrent);
      for (const { map } of failed) {
        map.load = undefined;
        map.failed = { error };
        map.cancelWaiters(error);
      }
      for (const member of failed) {
        const { map } = member;
        // The first handler may have started over, or closed the other map.
        if (isCurrent(member)) {
          map.element.dispatchEvent(new CustomEvent('musclemaperror', { bubbles: true, detail: { error } }));
        }
        if (isCurrent(member)) call(map.options.onMapError, error);
      }
      return { failed: new Set(failed.map(({ map }) => map)), error };
    }
    const arrived = members.map((member, i) => ({ ...member, pieces: pieces[i]! })).filter(isCurrent);
    for (const { map, body, pieces } of arrived) {
      map.load = undefined;
      map.commit(body, pieces);
      map.render();
    }
    for (const { map } of arrived) map.settle();
    return { failed: new Set() };
  }

  /** Swap images and masks in one task. `render` has to follow before the next frame. */
  private commit(body: Body, pieces: Pieces): void {
    // A view that goes away takes the focused muscle with it.
    this.focusAt = this.focusPosition();
    this.rendering = true;
    this.scene.setViews(body.views);
    for (const [view, pane] of this.scene.panes) {
      const { image, masks } = pieces[view] ?? {};
      if (image && image !== pane.image) {
        pane.image.replaceWith(image);
        pane.image = image;
      } else if (!image && pane.image.getAttribute('href') !== body.src[view]) {
        setImage(pane.image, body.src[view]!);
      }
      if (masks) pane.areas = createAreas(view as BodyView, masks);
    }
    this.displayed = this.arrived = body;
  }

  // --- drawing -------------------------------------------------------------

  /** Bring the SVG in line with the options and the body on screen. */
  private render(): void {
    const { options, compiled, scene } = this;
    const svg = this.element;
    this.rendering = true;
    try {
      const width = cssDimension(options.width, '100%');
      const height = cssDimension(options.height, 'auto');
      scene.put('class', options.className ?? '');
      scene.put('width', width, () => { svg.style.width = width; });
      scene.put('height', height, () => { svg.style.height = height; });

      // Describe the muscle in use while it is still here to be described.
      const last = this.announced && scene.find(this.announced.hit);
      if (last) this.announced!.info = this.describe(last);
      const focusAt = this.focusAt ?? this.focusPosition();
      this.focusAt = undefined;
      const moved = scene.layout(compiled, targetByOf(options));
      if (this.pointer && !this.usable(scene.find(this.pointer.hit))) this.pointer = undefined;
      if (this.tapped && !this.usable(scene.find(this.tapped.hit))) this.tapped = undefined;
      // WebKit can fire pointerout/over on a stationary pointer when the new
      // outline moves away. Keep the same muscle until the pointer moves again.
      if (moved) this.holdHover = this.pointer !== undefined;

      this.keepFocus(focusAt);
      const ms = compiled.transitionDuration;
      const fading = ms > 0 && !prefers(CALM);
      const clickable = this.interactive && ((options.hoverHighlight ?? true) || this.actionable ||
        [options.onMuscleEnter, options.onMuscleLeave, options.onMuscleClick].some((fn) => fn && !passive.has(fn)));
      scene.applyStyle(
        options,
        fading ? ['opacity', 'fill', 'stroke'].map((name) => `${name} ${ms}ms ease-out`).join(', ') : '',
        clickable,
      );
      this.paint();
    } finally {
      this.rendering = false;
    }

    const body = this.arrived;
    if (!body) return;
    this.arrived = undefined;
    for (const waiter of this.waiters.splice(0)) waiter.ready();
    queueMicrotask(() => {
      if (!this.destroyed && this.displayed === body) call(this.options.onReady, this);
    });
  }

  private paint(): void {
    this.scene.paint(this.options, this.compiled, {
      hovered: this.pointer && this.scene.find(this.pointer.hit)?.unit.key,
      focused: this.focused,
      selected: (unit) => this.isSelected(unit),
    });
  }

  /** Redraw what depends on the pointer and the focus, then tell the app. */
  private refresh(event?: MouseEvent): void {
    this.applyAccess();
    this.paint();
    this.settle(event);
  }

  // --- selection -----------------------------------------------------------

  private normalize(list: readonly MuscleTarget[], options: MapOptions): MuscleTarget[] {
    const groupless = new Set((options.registry ?? []).filter((m) => m && !m.group).map((m) => m.id));
    return normalizeTargets(list, selectByOf(options), options.selection === 'single', groupless);
  }

  /** Decide what happens to the map's own selection when the options change. */
  private carrySelection(prev: MapOptions): void {
    const { options } = this;
    if (options.selected === undefined && prev.selected !== undefined) {
      // Nobody owns the selection any more. Continue from the last one accepted.
      this.own = this.normalize(prev.selected, prev);
      this.ownBy = selectByOf(prev);
      this.pristine = false;
    }
    if (this.ownBy !== selectByOf(options)) {
      this.own = [];
      this.ownBy = selectByOf(options);
    }
    if (this.pristine) this.own = this.normalize(options.defaultSelected ?? [], options);
    else if (options.selection === 'single') this.own = this.own.slice(0, 1);
    this.readSelection();
  }

  private readSelection(): void {
    const { options } = this;
    const list = this.selecting ? this.normalize(options.selected ?? this.own, options) : [];
    const next = new Map(list.map((target) => [targetKey(target), target]));
    if ([...next.keys()].join('\n') !== [...this.selected.keys()].join('\n')) this.revision++;
    this.selected = next;
  }

  private propose(next: MuscleTarget[], change: SelectionChange): void {
    this.revision++;
    if (this.options.selected === undefined) {
      this.own = next;
      this.pristine = false;
      this.readSelection();
      this.render();
      this.settle();
    }
    call(this.options.onSelectionChange, next.map(copyTarget), change);
  }

  private isSelected({ target }: Unit): boolean {
    return includesTarget(this.selected, target);
  }

  /** Changes whenever a click that is being handled should no longer select. */
  private selectionRules(): string {
    const { selection, selected } = this.options;
    return [selection, selectByOf(this.options), selected === undefined, this.revision].join(' ');
  }

  // --- muscles and their names ---------------------------------------------

  private get interactive(): boolean {
    return this.options.interactive ?? true;
  }

  private get selecting(): boolean {
    return (this.options.selection ?? 'none') !== 'none';
  }

  /** Is there something to do with a muscle, so the keyboard has to reach it? */
  private get actionable(): boolean {
    const { tooltip, onMuscleClick } = this.options;
    return this.interactive && (this.selecting || !!tooltip || (!!onMuscleClick && !passive.has(onMuscleClick)));
  }

  private allowed(piece: Piece | undefined): piece is Piece {
    return !!piece && this.interactive && !this.scene.isDisabled(piece.unit);
  }

  /** Can this muscle be reached without pointing at it? What the pointer hits is visible by definition. */
  private usable(piece: Piece | undefined): piece is Piece {
    return this.allowed(piece) && piece.visible;
  }

  private muscle({ area: { mask } }: Piece): MuscleEventTarget {
    return { id: mask.id, group: mask.group ?? '', name: mask.name || mask.group || mask.id };
  }

  private describe(piece: Piece): MuscleInfo {
    const { unit, area } = piece;
    const { labels } = this.options;
    const state: MuscleState = {
      ...this.muscle(piece),
      target: copyTarget(unit.target),
      view: area.view,
      side: unit.side ?? area.mask.side ?? null,
      intensity: this.scene.intensityOf(unit),
      selected: this.isSelected(unit),
    };
    const custom = labels?.format && this.ask(() => labels.format!(state), '');
    return { ...state, label: (typeof custom === 'string' && custom.trim()) || nameOf(unit.target, area.mask, labels) };
  }

  /** Roles, names and the single tab stop. */
  private applyAccess(): void {
    const { options, scene, actionable, selecting } = this;
    scene.put('role', actionable ? 'toolbar' : 'img');
    const views = [...scene.panes.keys()].join(' and ');
    scene.setLabel(options.ariaLabel || `Muscle map, ${views}`, !!options.ariaLabel);
    const stops = this.focusable();
    if (!stops.some((unit) => unit.key === this.roving)) this.roving = stops[0]?.key;
    for (const pane of scene.panes.values()) setAttribute(pane.image, 'aria-hidden', actionable ? 'true' : null);
    for (const piece of scene.pieces) {
      const { path, unit } = piece;
      const button = actionable && scene.representative(unit) === piece;
      const disabled = scene.isDisabled(unit);
      setAttribute(path, 'role', button ? 'button' : null);
      setAttribute(path, 'aria-label', button ? this.describe(piece).label : null);
      setAttribute(path, 'aria-pressed', button && selecting ? String(this.isSelected(unit)) : null);
      setAttribute(path, 'aria-disabled', button && disabled ? 'true' : null);
      setAttribute(path, 'aria-hidden', actionable && !button ? 'true' : null);
      setAttribute(path, 'tabindex', button && !disabled ? (unit.key === this.roving ? 0 : -1) : null);
      // The map draws a ring that follows the muscle instead of its bounding box.
      path.style.outline = button ? 'none' : '';
    }
  }

  // --- events for the app --------------------------------------------------

  /** Where the pointer or the keyboard is, whichever was used last. */
  private get spot(): Spot | undefined {
    const unit = this.focused === undefined ? undefined : this.scene.units.get(this.focused);
    const piece = unit && this.scene.representative(unit);
    // Without a pointer to go by, the half on the left of the screen.
    const focused = piece && { hit: piece.hit, half: piece.side ?? (piece.area.view === 'front' ? 'right' as const : 'left' as const) };
    return this.lastInput === 'pointer' ? this.pointer ?? focused : focused ?? this.pointer;
  }

  /**
   * Call leave and enter until the app knows which muscle is in use. A handler
   * may change anything, the map itself included, so look again after each call.
   */
  private settle(event?: MouseEvent): void {
    if (this.settling) return;
    this.settling = true;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const hit = this.destroyed ? undefined : this.spot?.hit;
      const last = this.announced;
      if (hit === last?.hit) break;
      if (last) {
        const piece = this.scene.find(last.hit);
        this.announced = undefined;
        call(this.options.onMuscleLeave, last.muscle, event, piece ? this.describe(piece) : last.info);
      } else {
        const piece = this.scene.find(hit!)!;
        this.announced = { hit: hit!, muscle: this.muscle(piece), info: this.describe(piece) };
        call(this.options.onMuscleEnter, this.announced.muscle, event, this.announced.info);
      }
    }
    this.settling = false;
    this.followTooltip();
  }

  // --- focus ---------------------------------------------------------------

  private focusable(): Unit[] {
    return [...this.scene.units.values()].filter((unit) => this.usable(this.scene.representative(unit)));
  }

  /** The unit whose element has the focus of the page. */
  private focusedUnit(): Unit | undefined {
    const element = (this.element.getRootNode() as Document | ShadowRoot).activeElement;
    return element ? this.scene.byPath.get(element)?.unit : undefined;
  }

  private focusPosition(): { key: string; index: number } | undefined {
    const key = this.focusedUnit()?.key;
    return key === undefined ? undefined : { key, index: this.focusable().findIndex((unit) => unit.key === key) };
  }

  /** A change of the body must not throw a keyboard user back to the top of the page. */
  private keepFocus(was: { key: string; index: number } | undefined): void {
    const stops = was && this.actionable ? this.focusable() : [];
    const unit = was && (stops.find(({ key }) => key === was.key) ??
      stops[Math.min(Math.max(was.index, 0), stops.length - 1)]);
    if (this.focused !== undefined) this.focused = unit?.key;
    if (unit) this.roving = unit.key;
    this.applyAccess();
    if (!was || (unit && this.focusedUnit() === unit)) return;
    if (unit) {
      this.scene.representative(unit)!.path.focus({ preventScroll: true });
    } else {
      setAttribute(this.element, 'tabindex', -1);
      this.element.style.outline = 'none';
      this.element.focus({ preventScroll: true });
    }
  }

  /** The keyboard is on this unit now. */
  private showFocus(key: string): void {
    this.focused = this.roving = key;
    this.lastInput = 'focus';
    this.tapped = undefined;
    this.refresh();
  }

  private readonly onFocusIn = (event: FocusEvent): void => {
    const visible = this.byKeyboard;
    this.byKeyboard = false;
    const piece = this.scene.byPath.get(event.target as Element);
    if (this.rendering || !piece || !this.actionable) return;
    if (visible || piece.path.matches(':focus-visible')) {
      this.showFocus(piece.unit.key);
      return;
    }
    // A click focuses too. The ring of the muscle the keyboard was on goes away.
    this.roving = piece.unit.key;
    this.focused = undefined;
    this.refresh();
  };

  private readonly onFocusOut = (event: FocusEvent): void => {
    if (this.rendering || this.destroyed) return;
    this.space = undefined;
    // Within the map focusin follows, and some browsers report a removed element late.
    if (this.focused === undefined || this.scene.byPath.has(event.relatedTarget as Element) || this.focusedUnit()) return;
    this.focused = undefined;
    this.refresh();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const unit = this.scene.byPath.get(event.target as Element)?.unit;
    if (!unit || !this.actionable || event.altKey || event.ctrlKey || event.metaKey) return;
    const stops = this.focusable();
    const at = stops.indexOf(unit);
    const steps: Record<string, number> = {
      ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: stops.length - 1,
    };
    const step = steps[event.key];
    if (step !== undefined) {
      event.preventDefault();
      const next = stops[(step + stops.length) % stops.length];
      if (next === unit) this.showFocus(unit.key);
      if (!next || next === unit) return;
      // Reported by focusin, which also runs the handlers of the app.
      this.byKeyboard = true;
      this.scene.representative(next)!.path.focus();
      this.byKeyboard = false;
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Space would scroll the page.
    event.preventDefault();
    if (event.repeat) return;
    if (this.focused !== unit.key) this.showFocus(unit.key);
    if (event.key === ' ') this.space = unit.key;
    else this.press(unit.key);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (event.key !== ' ') return;
    const key = this.space;
    this.space = undefined;
    if (key !== undefined) this.press(key);
  };

  /** Same path as a mouse: one real click event, seen by everyone who listens for it. */
  private press(key: string): void {
    // A handler may have moved the focus or removed the muscle since the key went down.
    const unit = this.destroyed ? undefined : this.focusedUnit();
    const piece = unit?.key === key ? this.scene.representative(unit) : undefined;
    if (!this.usable(piece)) return;
    piece.path.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
  }

  // --- pointer -------------------------------------------------------------

  /** The muscle under an event, if it belongs to this map and can be used. */
  private pieceAt(target: EventTarget | null): Piece | undefined {
    const piece = this.scene.byPath.get(target as Element);
    return this.allowed(piece) ? piece : undefined;
  }

  /**
   * A tap sends enter and leave around the finger, before the click. For a
   * picker or a tooltip that is only a flicker.
   */
  private ignoresHover(event: PointerEvent): boolean {
    return event.pointerType === 'touch' && (this.selecting || !!this.options.tooltip);
  }

  private setPointer(piece: Piece | undefined, event: MouseEvent): void {
    const spot = piece && { hit: piece.hit, half: this.halfAt(piece, event.clientX) };
    if (sameSpot(spot, this.pointer)) return;
    this.pointer = spot;
    this.lastInput = 'pointer';
    if (spot) this.tapped = undefined;
    this.paint();
    this.settle(event);
  }

  private readonly resumeHover = (event: PointerEvent): void => {
    if (!this.holdHover) return;
    this.holdHover = false;
    this.setPointer(this.ignoresHover(event) ? undefined : this.pieceAt(event.target), event);
  };

  private readonly onPointerOver = (event: PointerEvent): void => {
    if (this.holdHover || this.ignoresHover(event)) return;
    const piece = this.pieceAt(event.target);
    if (piece) this.setPointer(piece, event);
  };

  private readonly onPointerOut = (event: PointerEvent): void => {
    if (this.holdHover || this.ignoresHover(event)) return;
    // Going straight to another muscle is one step, reported by pointerover.
    if (!this.pieceAt(event.relatedTarget)) this.setPointer(undefined, event);
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerType = event.pointerType;
  };

  private readonly onClick = (event: MouseEvent): void => {
    const touch = this.pointerType === 'touch';
    this.pointerType = '';
    const piece = this.pieceAt(event.target);
    if (!piece) {
      if (this.tapped) this.tooltip?.hide();
      return;
    }
    const { hit, unit: { key } } = piece;
    const half = this.halfAt(piece, event.clientX);
    const rules = this.selectionRules();
    call(this.options.onMuscleClick, this.muscle(piece), event, this.describe(piece));

    // The handler may have destroyed the map, blocked the muscle or made its own choice.
    const now = this.destroyed ? undefined : this.scene.find(hit, piece.side);
    if (!this.allowed(now) || now.unit.key !== key) return;
    if (this.selecting && this.selectionRules() === rules) {
      const { target } = now.unit;
      const selected = !this.isSelected(now.unit);
      this.propose(
        toggleTarget(this.selected, target, this.options.selection === 'single'),
        { target: copyTarget(target), selected },
      );
    }
    if (touch && !this.destroyed && this.options.tooltip && this.allowed(this.scene.find(hit))) this.tap({ hit, half });
  };

  // --- tooltip -------------------------------------------------------------

  /** Nothing hovers on a phone, so a tap opens the tooltip and a second one closes it. */
  private tap(spot: Spot): void {
    if (this.tapped && this.tapped.hit === spot.hit) {
      this.tooltip?.hide();
      return;
    }
    this.tapped = spot;
    this.dismissed = undefined;
    this.followTooltip();
  }

  /** Open, move, refresh or close the tooltip, depending on the muscle in use. */
  private followTooltip(): void {
    const spot = this.destroyed ? undefined : this.tapped ?? this.spot;
    if (!sameSpot(spot, this.dismissed)) this.dismissed = undefined;
    const text = spot ? this.tooltipText(spot) : '';
    if (spot && !text) {
      this.tooltip?.hide();
    } else if (spot && !this.dismissed) {
      const moved = this.leaving || !sameSpot(spot, this.tooltipAt);
      this.leaving = false;
      this.tooltipAt = spot;
      if (moved) {
        this.tooltip ??= new Tooltip(this.container, this.element, `${this.uid}-tooltip`, this.onTooltipClose);
        this.tooltip.show(text, () => this.scene.boxOnScreen(spot.hit, spot.half));
      } else {
        this.tooltip!.write(text);
      }
      this.describeBy(spot, text);
    } else if (!spot && this.tooltipAt) {
      // On its way out. Keep it correct, or drop it when its muscle is gone.
      const last = this.tooltipText(this.tooltipAt);
      if (!last || this.destroyed) this.tooltip!.hide();
      else this.tooltip!.write(last);
      if (this.tooltipAt && !this.leaving) this.tooltip!.hide(true);
      this.leaving = this.tooltipAt !== undefined;
    }
  }

  private tooltipText({ hit, half }: Spot): string {
    const { tooltip } = this.options;
    const piece = this.scene.find(hit, half);
    if (!tooltip || !this.allowed(piece)) return '';
    const info = this.describe(piece);
    const text = typeof tooltip === 'function' ? this.ask(() => tooltip(info), '') : info.label;
    return typeof text === 'string' ? text.trim() : '';
  }

  /** Read the tooltip out as a description, unless it only repeats the name. */
  private describeBy(spot: Spot | undefined, text = ''): void {
    const button = spot && this.scene.representative(this.scene.find(spot.hit)!.unit)?.path;
    for (const { path } of this.scene.pieces) {
      const described = path === button && text !== path.getAttribute('aria-label');
      setAttribute(path, 'aria-describedby', described ? `${this.uid}-tooltip` : null);
    }
  }

  private readonly onTooltipClose = (): void => {
    // Closed with Escape or a tap, it stays away until another muscle is used.
    // After fading out it may come back with the next visit.
    this.dismissed = this.leaving ? undefined : this.tooltipAt;
    this.tooltipAt = this.tapped = undefined;
    this.leaving = false;
    this.describeBy(undefined);
  };

  /** Above the arm being pointed at, not between the two. */
  private halfAt(piece: Piece, x: number): MuscleSide {
    if (piece.side || !piece.area.halves) return piece.side;
    const distance = (half: Side) => {
      const box = this.scene.boxOnScreen(piece.hit, half);
      return box ? Math.abs(box.left + box.width / 2 - x) : 0;
    };
    return distance('left') <= distance('right') ? 'left' : 'right';
  }
}
