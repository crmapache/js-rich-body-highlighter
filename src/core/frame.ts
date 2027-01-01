import type { BodyView } from '../data/types';
import { BODY_HEIGHT_PX, BODY_WIDTH_PX, PX2MM, SVG_NS, VIEWBOX_HEIGHT, VIEWBOX_WIDTH } from './constants';
import { namesMask, type Area } from './targets';
import type { Crop, MuscleTarget, Rect } from './types';

/** Room around muscles shown up close, in viewBox units. */
const PADDING = 8;

const pixels = (x: number, y: number, width: number, height: number): Rect => ({
  x: x * PX2MM, y: y * PX2MM, width: width * PX2MM, height: height * PX2MM,
});

/**
 * Presets in pixels of the source images. They fit every bundled body, so
 * switching builds does not zoom. The halves overlap around the hips: the
 * forearms end at y = 1018 and the glutes start at 812.
 */
const PRESETS = {
  none: pixels(0, 0, BODY_WIDTH_PX, BODY_HEIGHT_PX),
  body: pixels(160, 32, 1045, 1996),
  upper: pixels(160, 32, 1045, 1024),
  lower: pixels(160, 784, 1045, 1244),
};

/** Called with every crop before it is applied. An impossible one must not reach the screen. */
export function checkCrop(crop: Crop): void {
  if (Array.isArray(crop)) return;
  if (typeof crop === 'string') {
    if (!Object.prototype.hasOwnProperty.call(PRESETS, crop)) throw new RangeError(`[MuscleMap] Unknown crop ${crop}`);
    return;
  }
  const { x, y, width, height } = (crop ?? {}) as Rect;
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new TypeError('[MuscleMap] crop needs x, y, width and height');
  }
  if (!intersect(crop as Rect, PRESETS.none)) throw new RangeError('[MuscleMap] crop is outside the body');
}

function intersect(a: Rect, b: Rect): Rect | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

function union(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x, y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

const mirror = (box: Rect): Rect => ({ ...box, x: VIEWBOX_WIDTH - box.x - box.width });

type Offset = Area['mask']['offset'];

/** Geometry of outlines, in body coordinates. */
export interface Measure {
  box(d: string, offset: Offset): Rect;
  /** Is any of the filled outline inside the frame? */
  meets(d: string, offset: Offset, frame: Rect): boolean;
  /** Drop everything but these outlines. A mask editor produces new ones all the time. */
  keep(outlines: ReadonlySet<string>): void;
}

/** Resolution of the check at the edge of a frame, in pixels of its longer side. */
const GRID = 128;
/** Coverage that counts, out of 255. Some browsers add a little noise to canvases. */
const COVERED = 8;

/**
 * Measures in an SVG of its own: a map inside a hidden tab has no geometry to
 * ask for. Results are kept as long as their outlines are in use.
 */
export function createMeasure(document: Document): Measure {
  const boxes = new Map<string, Rect>();
  let canvas: CanvasRenderingContext2D | null | undefined;

  const boxOf = (d: string): Rect => {
    let box = boxes.get(d);
    if (!box) {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden';
      const path = svg.appendChild(document.createElementNS(SVG_NS, 'path'));
      path.setAttribute('d', d);
      // Not in the body: it may be a shadow host, which renders none of its children.
      document.documentElement.append(svg);
      const { x, y, width, height } = path.getBBox();
      svg.remove();
      boxes.set(d, box = { x, y, width, height });
    }
    return box;
  };

  return {
    box(d, offset) {
      const box = boxOf(d);
      return offset ? { ...box, x: box.x + offset.x * PX2MM, y: box.y + offset.y * PX2MM } : box;
    },
    meets(d, offset, frame) {
      const x = frame.x - (offset?.x ?? 0) * PX2MM;
      const y = frame.y - (offset?.y ?? 0) * PX2MM;
      const box = boxOf(d);
      const common = intersect(box, { ...frame, x, y });
      if (!common) return false;
      if (common.width === box.width && common.height === box.height) return true;
      // A corner of the box may hang into the frame while the muscle curves
      // around it. Fill the frame like the map does, and see if anything shows.
      canvas ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (!canvas) return true;
      const fit = GRID / Math.max(frame.width, frame.height);
      const width = canvas.canvas.width = Math.ceil(frame.width * fit);
      const height = canvas.canvas.height = Math.ceil(frame.height * fit);
      // Whole pixels have to end exactly where the frame ends, or a muscle right
      // behind its edge would count.
      const [sx, sy] = [width / frame.width, height / frame.height];
      canvas.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
      canvas.fill(new Path2D(d));
      const { data } = canvas.getImageData(0, 0, width, height);
      for (let i = 3; i < data.length; i += 4) if (data[i]! > COVERED) return true;
      return false;
    },
    keep(outlines) {
      for (const d of boxes.keys()) if (!outlines.has(d)) boxes.delete(d);
    },
  };
}

function boxes(target: MuscleTarget, { mask, halves }: Area, measure: Measure): Rect[] {
  if (!namesMask(target, mask)) return [];
  if (!target.side) return [measure.box(mask.d, mask.offset)];
  if (!halves) return mask.side === target.side ? [measure.box(mask.d, mask.offset)] : [];
  return [measure.box(halves[target.side], mask.offset)];
}

/** The part of each view to show. Views side by side always get the same size. */
export function frameOf(
  crop: Crop,
  views: readonly BodyView[],
  areas: readonly Area[],
  measure: Measure,
): (view: BodyView) => Rect {
  if (typeof crop === 'string') return () => PRESETS[crop];
  if (!Array.isArray(crop)) return () => intersect(crop as Rect, PRESETS.none)!;

  // The same arm is on opposite sides of the two views. Look for it in the
  // mirrored back, then turn the frame around again for that view.
  const pair = views.length > 1;
  const found = (crop as readonly MuscleTarget[]).flatMap((target) => areas.flatMap((area) =>
    boxes(target, area, measure).map((box) => (pair && area.view === 'back' ? mirror(box) : box))));
  if (!found.length) return () => PRESETS.none;
  const box = union(found);
  const padded = {
    x: box.x - PADDING, y: box.y - PADDING, width: box.width + 2 * PADDING, height: box.height + 2 * PADDING,
  };
  const frame = intersect(padded, { x: 0, y: 0, width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT }) ?? PRESETS.none;
  return (view) => (pair && view === 'back' ? mirror(frame) : frame);
}
