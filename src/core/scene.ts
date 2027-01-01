import type { BodyView, MuscleSide } from '../data/types';
import { DEFAULT_BLEND_MODE, PX2MM, SVG_NS, VIEWBOX_HEIGHT, VIEWBOX_WIDTH } from './constants';
import { frameOf, type Measure } from './frame';
import type { Compiled } from './options';
import { readData, resolvePaint, type Data } from './paint';
import type { Drawing } from './png';
import {
  createUnits, isSided, namesMask, SIDES, targetKey, targetOf, touches, type Area, type Unit,
} from './targets';
import type { MapOptions, Rect, TargetBy } from './types';

/** One view of the body: a picture with its masks. */
export interface Pane {
  view: BodyView;
  root: SVGGElement;
  image: SVGImageElement;
  layer: SVGGElement;
  /** Outlines and the focus ring. Not blended, so a light line stays visible. */
  lines: SVGGElement;
  clip?: SVGClipPathElement;
  frame: Rect;
  areas: Area[];
}

/** One painted path: a whole mask, or a half of it when the sides differ. */
export interface Piece {
  key: string;
  pane: Pane;
  area: Area;
  side: MuscleSide;
  d: string;
  unit: Unit;
  /** What enter and leave events count as one muscle. */
  hit: string;
  path: SVGPathElement;
  line?: SVGPathElement;
  data: Data;
  /** Inside the frame, at least in part. */
  visible: boolean;
}

/** What people are doing with the map right now. */
export interface Attention {
  hovered?: string;
  focused?: string;
  selected: (unit: Unit) => boolean;
}

const FOCUS_RING = [['#ffffff', 6], ['#0b57d0', 3]] as const;
const FULL: Rect = { x: 0, y: 0, width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT };

/** Write only what changed: most updates touch a couple of muscles. */
export function setAttribute(element: Element, name: string, value: string | number | null | undefined): void {
  if (value === null || value === undefined) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else if (element.getAttribute(name) !== String(value)) {
    element.setAttribute(name, String(value));
  }
}

/** The SVG of a map: which paths there are and what they look like. Knows nothing of events. */
export class Scene {
  readonly svg: SVGSVGElement;
  readonly panes = new Map<BodyView, Pane>();
  pieces: Piece[] = [];
  units = new Map<string, Unit>();
  byPath = new Map<Element, Piece>();
  private disabled = new Set<string>();
  private size = { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT };
  /** Last values written to the root, see {@link put}. */
  private readonly written = new Map<string, string>();

  constructor(
    private readonly container: HTMLElement,
    private readonly measure: Measure,
    private readonly uid: string,
  ) {
    this.svg = this.create('svg');
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    this.svg.style.display = 'block';
    // Isolate so `mix-blend-mode` blends masks against the body image only,
    // never against whatever is painted behind the <svg> on the page.
    this.svg.style.isolation = 'isolate';
  }

  private create<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
    return this.container.ownerDocument.createElementNS(SVG_NS, name);
  }

  /**
   * Write to the root only when our own value changes. Apps reach for
   * `map.element` to add a class or a label, and an update must not undo that.
   */
  put(name: string, value: string, write = () => this.svg.setAttribute(name, value)): void {
    if (this.written.get(name) === value) return;
    this.written.set(name, value);
    write();
  }

  /** The accessible name, unless the app has written its own on the element. */
  setLabel(label: string, explicit: boolean): void {
    const current = this.svg.getAttribute('aria-label');
    if (explicit || current === null || current === this.written.get('aria-label')) this.put('aria-label', label);
  }

  // --- views ---------------------------------------------------------------

  createImage(): SVGImageElement {
    const image = this.create('image');
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(VIEWBOX_WIDTH));
    image.setAttribute('height', String(VIEWBOX_HEIGHT));
    image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    return image;
  }

  /** Make sure exactly these views are in the SVG, front before back. */
  setViews(views: readonly BodyView[]): void {
    for (const [view, pane] of this.panes) {
      if (views.includes(view)) continue;
      pane.root.remove();
      pane.clip?.remove();
      this.panes.delete(view);
    }
    const panes = views.map((view) => this.panes.get(view) ?? this.createPane(view));
    this.panes.clear();
    for (const pane of panes) this.panes.set(pane.view, pane);
    panes.forEach(({ root }, i) => {
      const at = this.svg.querySelectorAll(':scope > .mm-view').item(i);
      if (at !== root) this.svg.insertBefore(root, at);
    });
  }

  private createPane(view: BodyView): Pane {
    const root = this.create('g');
    root.setAttribute('class', 'mm-view');
    root.setAttribute('data-view', view);
    const image = this.createImage();
    const layer = this.create('g');
    layer.setAttribute('class', 'mm-muscle-layer');
    const lines = this.createOverlay('mm-outline-layer');
    root.append(image, layer, lines);
    return { view, root, image, layer, lines, frame: FULL, areas: [] };
  }

  /** A layer that is only there to be looked at. */
  private createOverlay(name: string): SVGGElement {
    const overlay = this.create('g');
    overlay.setAttribute('class', name);
    overlay.setAttribute('pointer-events', 'none');
    overlay.setAttribute('aria-hidden', 'true');
    return overlay;
  }

  // --- geometry ------------------------------------------------------------

  /** Cut the views to the crop and bring the paths in line with the masks. Returns true when one moved. */
  layout(compiled: Compiled, by: TargetBy): boolean {
    const areas = [...this.panes.values()].flatMap((pane) => pane.areas);
    this.applyFrame(compiled, areas);
    return this.syncPieces(compiled, areas, by);
  }

  private applyFrame({ crop }: Compiled, areas: readonly Area[]): void {
    const views = [...this.panes.keys()];
    const frame = frameOf(crop, views, areas, this.measure);
    const { width, height } = frame('front');
    this.size = { width: width * views.length, height };
    const ratio = `${this.size.width} / ${height}`;
    this.put('viewBox', `0 0 ${this.size.width} ${height}`);
    this.put('aspect-ratio', ratio, () => { this.svg.style.aspectRatio = ratio; });

    views.forEach((view, i) => {
      const pane = this.panes.get(view)!;
      const { x, y } = pane.frame = frame(view);
      const moved = [i * width - x, -y].map((n) => n || 0);
      setAttribute(pane.root, 'transform', moved.some(Boolean) ? `translate(${moved.join(' ')})` : null);
      if (crop === 'none') {
        pane.clip?.remove();
        pane.clip = undefined;
      } else {
        if (!pane.clip) {
          pane.clip = this.create('clipPath');
          pane.clip.id = `${this.uid}-${view}`;
          pane.clip.append(this.create('rect'));
          this.svg.prepend(pane.clip);
        }
        const rect = pane.clip.firstElementChild!;
        for (const [name, value] of Object.entries(pane.frame)) setAttribute(rect, name, value);
      }
      setAttribute(pane.root, 'clip-path', pane.clip ? `url(#${pane.clip.id})` : null);
    });
  }

  /**
   * One path per mask, or one per half as soon as the halves can look or behave
   * differently. Existing nodes are kept, so a change never drops the pointer.
   */
  private syncPieces({ highlights, disabledTargets, crop }: Compiled, areas: readonly Area[], by: TargetBy): boolean {
    const sided = isSided(by);
    const previous = new Map(this.pieces.map((piece) => [piece.key, piece]));
    this.units = createUnits(areas, by);
    this.disabled.clear();

    let moved = false;
    const pieces: Piece[] = [];
    for (const pane of this.panes.values()) {
      for (const area of pane.areas) {
        const { mask, halves } = area;
        const split = halves && (sided || highlights.some((h) => h.side && namesMask(h, mask)));
        for (const side of split ? SIDES : [null]) {
          const key = [pane.view, side ?? '', mask.id].join(' ');
          const d = side ? halves![side] : mask.d;
          const unit = this.units.get(targetKey(targetOf(area, side, by)))!;
          if (disabledTargets.some((target) => touches(target, area, side))) this.disabled.add(unit.key);
          const old = previous.get(key);
          const path = old?.path ?? this.create('path');
          const transform = mask.offset && (mask.offset.x || mask.offset.y)
            ? `translate(${mask.offset.x * PX2MM} ${mask.offset.y * PX2MM})` : null;
          if (old?.d !== d || path.getAttribute('transform') !== transform) {
            moved = true;
            for (const element of old?.line ? [path, old.line] : [path]) {
              element.setAttribute('d', d);
              setAttribute(element, 'transform', transform);
            }
          }
          setAttribute(path, 'data-muscle-id', mask.id);
          setAttribute(path, 'data-muscle-group', mask.group);
          setAttribute(path, 'data-view', pane.view);
          setAttribute(path, 'data-side', side ?? mask.side ?? (halves ? 'both' : 'none'));
          pieces.push({
            key, pane, area, side, d, unit, path, line: old?.line,
            hit: [pane.view, sided ? side ?? '' : '', mask.id].join(' '),
            data: readData(highlights, area, side),
            visible: crop === 'none' || this.measure.meets(d, mask.offset, pane.frame),
          });
          previous.delete(key);
        }
      }
    }
    for (const { path, line } of previous.values()) {
      path.remove();
      line?.remove();
    }
    this.pieces = pieces;
    this.byPath = new Map(pieces.map((piece) => [piece.path, piece]));
    this.measure.keep(new Set(areas.flatMap(({ mask, halves }) => (halves ? [mask.d, halves.left, halves.right] : [mask.d]))));

    // Keep an existing node under the pointer when only the outline changes.
    for (const pane of this.panes.values()) {
      pieces.filter((piece) => piece.pane === pane).forEach(({ path }, i) => {
        const sibling = pane.layer.children.item(i);
        if (sibling !== path) pane.layer.insertBefore(path, sibling);
      });
    }
    return moved || previous.size > 0;
  }

  // --- looking things up ---------------------------------------------------

  find(hit: string, half?: MuscleSide): Piece | undefined {
    const pieces = this.pieces.filter((piece) => piece.hit === hit);
    return pieces.find((piece) => half && piece.side === half) ?? pieces.find((piece) => piece.visible) ?? pieces[0];
  }

  /** The path that stands for a unit in the accessibility tree. */
  representative(unit: Unit): Piece | undefined {
    return this.pieces.find((piece) => piece.unit === unit && piece.visible);
  }

  isDisabled(unit: Unit): boolean {
    return this.disabled.has(unit.key);
  }

  /** Intensity of a unit. A half outside the frame may carry other data than the one on screen. */
  intensityOf(unit: Unit): number {
    const pieces = this.pieces.filter((piece) => piece.unit === unit);
    const shown = pieces.filter((piece) => piece.visible);
    return Math.max(...(shown.length ? shown : pieces).map(({ data }) => data.intensity));
  }

  /** Where a muscle, or one half of it, is in the window. Cut to the map. */
  boxOnScreen(hit: string, half: MuscleSide): DOMRect | undefined {
    const piece = this.find(hit, half);
    const matrix = piece?.path.getScreenCTM();
    if (!piece || !matrix) return undefined;
    const d = half && !piece.side && piece.area.halves ? piece.area.halves[half] : piece.d;
    const box = this.measure.box(d, undefined);
    const a = new DOMPoint(box.x, box.y).matrixTransform(matrix);
    const b = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(matrix);
    const map = this.svg.getBoundingClientRect();
    const left = Math.max(Math.min(a.x, b.x), map.left);
    const top = Math.max(Math.min(a.y, b.y), map.top);
    return new DOMRect(left, top, Math.min(Math.max(a.x, b.x), map.right) - left, Math.min(Math.max(a.y, b.y), map.bottom) - top);
  }

  // --- paint ---------------------------------------------------------------

  applyStyle(options: MapOptions, transition: string, clickable: boolean): void {
    for (const { path, line, unit } of this.pieces) {
      path.style.mixBlendMode = options.blendMode ?? DEFAULT_BLEND_MODE;
      // `pointer` only makes sense if hovering or clicking a mask does something.
      path.style.cursor = clickable && !this.isDisabled(unit) ? 'pointer' : '';
      path.style.transition = transition;
      if (line) line.style.transition = transition;
    }
  }

  paint(options: MapOptions, compiled: Compiled, attention: Attention): void {
    for (const piece of this.pieces) {
      const { path, unit, data } = piece;
      const state = {
        hovered: unit.key === attention.hovered,
        focused: unit.key === attention.focused,
        selected: attention.selected(unit),
      };
      const { color, opacity, outline } = resolvePaint(data, options, compiled, state);
      // Fading out in another color would flash, so a vanishing muscle keeps its own.
      if (opacity > 0 || !path.style.transition || !path.hasAttribute('fill')) setAttribute(path, 'fill', color);
      if (path.style.opacity !== String(opacity)) path.style.opacity = String(opacity);
      setAttribute(path, 'data-state', this.states(piece, state));
      this.drawLine(piece, outline, compiled.outlineWidth);
    }
    this.drawFocus(attention.focused);
  }

  private states({ data, unit }: Piece, state: { hovered: boolean; focused: boolean; selected: boolean }): string {
    const all = { highlighted: data.intensity > 0, ...state, disabled: this.isDisabled(unit) };
    return Object.entries(all).filter(([, on]) => on).map(([name]) => name).join(' ');
  }

  private drawLine(piece: Piece, color: string | undefined, width: number): void {
    if (!piece.line) {
      if (!color) return;
      const line = piece.line = this.createLine(piece);
      line.style.opacity = '0';
      piece.pane.lines.append(line);
      if (piece.path.style.transition) {
        // Commit the invisible state, or there is nothing to fade in from.
        void getComputedStyle(line).opacity;
        line.style.transition = piece.path.style.transition;
      }
    }
    if (color) {
      setAttribute(piece.line, 'stroke', color);
      setAttribute(piece.line, 'stroke-width', width);
    }
    piece.line.style.opacity = color ? '1' : '0';
  }

  private createLine({ path, d }: Piece): SVGPathElement {
    const line = this.create('path');
    setAttribute(line, 'd', d);
    setAttribute(line, 'transform', path.getAttribute('transform'));
    setAttribute(line, 'fill', 'none');
    setAttribute(line, 'stroke-linejoin', 'round');
    setAttribute(line, 'vector-effect', 'non-scaling-stroke');
    return line;
  }

  /** Two tones, so the ring stands out on any color and in both themes. */
  private drawFocus(focused: string | undefined): void {
    for (const pane of this.panes.values()) {
      pane.root.querySelector(':scope > .mm-focus-layer')?.remove();
      const pieces = this.pieces.filter((piece) => piece.pane === pane && piece.unit.key === focused);
      if (!pieces.length) continue;
      const ring = this.createOverlay('mm-focus-layer');
      for (const [color, width] of FOCUS_RING) {
        for (const piece of pieces) {
          const line = this.createLine(piece);
          setAttribute(line, 'stroke', color);
          setAttribute(line, 'stroke-width', width);
          ring.append(line);
        }
      }
      pane.root.append(ring);
    }
  }

  // --- image ---------------------------------------------------------------

  /** Everything the PNG needs, in final colors and without hover or focus. */
  snapshot(
    options: MapOptions,
    compiled: Compiled,
    selected: (unit: Unit) => boolean,
    background: string | undefined,
  ): Drawing {
    const { width, height } = this.svg.getBoundingClientRect();
    const scale = Math.min(width / this.size.width, height / this.size.height) || 1 / PX2MM;
    return {
      document: this.container.ownerDocument,
      ...this.size,
      lineWidth: compiled.outlineWidth / scale,
      blend: options.blendMode ?? DEFAULT_BLEND_MODE,
      background: background && this.resolveBackground(background),
      views: [...this.panes.values()].map((pane, i) => ({
        src: pane.image.getAttribute('href')!,
        left: i * pane.frame.width,
        frame: pane.frame,
        pieces: this.paneAtRest(pane, options, compiled, selected),
      })),
    };
  }

  /**
   * Ask the browser what the muscles look like at rest. Only paths in the same
   * place know what `var()`, `currentColor` or a style sheet of the page mean, so
   * the whole layer is copied for a moment. The real one keeps its animations.
   */
  private paneAtRest(
    pane: Pane,
    options: MapOptions,
    compiled: Compiled,
    isSelected: (unit: Unit) => boolean,
  ): Drawing['views'][number]['pieces'] {
    const pieces = this.pieces.filter((piece) => piece.pane === pane).map((piece) => {
      const selected = isSelected(piece.unit);
      return { piece, selected, paint: resolvePaint(piece.data, options, compiled, { selected, hovered: false }) };
    });
    const copy = pane.layer.cloneNode(true) as SVGGElement;
    const lines = pieces.map(({ piece, selected, paint }, i) => {
      const path = copy.children.item(i) as SVGPathElement;
      path.style.transition = path.style.animation = 'none';
      path.style.opacity = String(paint.opacity);
      path.setAttribute('fill', paint.color);
      path.setAttribute('data-state', this.states(piece, { selected, hovered: false, focused: false }));
      const line = this.createLine(piece);
      line.setAttribute('stroke', paint.outline ?? 'none');
      return line;
    });
    pane.layer.after(copy);
    pane.lines.append(...lines);
    const found = pieces.map(({ piece }, i) => {
      const { fill, opacity } = getComputedStyle(copy.children.item(i)!);
      const { x = 0, y = 0 } = piece.area.mask.offset ?? {};
      return {
        d: piece.d, x: x * PX2MM, y: y * PX2MM, fill, opacity: Number(opacity), stroke: getComputedStyle(lines[i]!).stroke,
      };
    });
    copy.remove();
    for (const line of lines) line.remove();
    return found;
  }

  private resolveBackground(value: string): string {
    const probe = this.container.ownerDocument.createElement('i');
    probe.style.backgroundColor = value;
    if (!probe.style.backgroundColor) throw new TypeError(`[MuscleMap] ${value} is not a color`);
    this.container.append(probe);
    const { backgroundColor } = getComputedStyle(probe);
    probe.remove();
    return backgroundColor;
  }
}
