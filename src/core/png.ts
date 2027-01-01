import { BODY_HEIGHT_PX, BODY_WIDTH_PX, PX2MM } from './constants';
import type { Rect } from './types';

/** A finished frame, independent of the DOM it was read from. */
export interface Drawing {
  document: Document;
  width: number;
  height: number;
  lineWidth: number;
  blend: string;
  background?: string;
  views: {
    src: string;
    left: number;
    frame: Rect;
    pieces: { d: string; x: number; y: number; fill: string; opacity: number; stroke?: string }[];
  }[];
}

// Beyond this, phones silently return an empty canvas.
const MAX_SIDE = 8192;
const MAX_PIXELS = 4096 * 4096;

/** The canvas shares all blend modes with CSS but names these two its own way. */
const CANVAS_NAMES: Record<string, string> = { normal: 'source-over', 'plus-lighter': 'lighter' };

/** A canvas ignores a color it does not know and goes on with the last one. */
function setColor(context: CanvasRenderingContext2D, property: 'fillStyle' | 'strokeStyle', color: string): void {
  const results = ['#000000', '#ffffff'].map((other) => {
    context[property] = other;
    context[property] = color;
    return context[property];
  });
  if (results[0] !== results[1]) throw new Error(`[MuscleMap] PNG export cannot draw ${color}`);
}

async function loadImage(document: Document, src: string): Promise<HTMLImageElement> {
  const image = document.createElement('img');
  // Without permission from its server, a drawn image makes the canvas unreadable.
  if (new URL(src, document.baseURI).origin !== document.defaultView!.location.origin) image.crossOrigin = 'anonymous';
  image.src = src;
  try {
    await image.decode();
  } catch {
    throw new Error(`[MuscleMap] Could not read ${src} for the PNG. Images from another site need CORS headers`);
  }
  return image;
}

/** Draws with the same blend modes as the screen, so the relief of the muscles is kept. */
export async function renderPng(drawing: Drawing, requested?: number): Promise<Blob> {
  const { document, blend } = drawing;
  const width = requested ?? Math.round(drawing.width / PX2MM);
  const scale = width / drawing.width;
  const height = Math.max(1, Math.round(drawing.height * scale));
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new RangeError(`[MuscleMap] A PNG of ${width}x${height} is too large. Pass a smaller width`);
  }
  const images = await Promise.all(drawing.views.map((view) => loadImage(document, view.src)));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('[MuscleMap] This browser cannot draw a canvas');
  const mode = (CANVAS_NAMES[blend] ?? blend) as GlobalCompositeOperation;
  context.globalCompositeOperation = mode;
  if (context.globalCompositeOperation !== mode) {
    throw new Error(`[MuscleMap] PNG export does not support the blend mode ${blend}`);
  }
  context.imageSmoothingQuality = 'high';
  context.lineJoin = 'round';

  drawing.views.forEach(({ left, frame, pieces }, i) => {
    context.save();
    context.setTransform(scale, 0, 0, scale, (left - frame.x) * scale, -frame.y * scale);
    context.beginPath();
    context.rect(frame.x, frame.y, frame.width, frame.height);
    context.clip();

    const image = images[i]!;
    const body = { width: BODY_WIDTH_PX * PX2MM, height: BODY_HEIGHT_PX * PX2MM };
    // Same as preserveAspectRatio="xMidYMid meet" for an image of another shape.
    const fit = Math.min(body.width / (image.naturalWidth || body.width), body.height / (image.naturalHeight || body.height));
    const w = image.naturalWidth ? image.naturalWidth * fit : body.width;
    const h = image.naturalHeight ? image.naturalHeight * fit : body.height;
    context.globalCompositeOperation = 'source-over';
    context.drawImage(image, (body.width - w) / 2, (body.height - h) / 2, w, h);

    const outlines = pieces.map((piece) => {
      const path = new Path2D();
      path.addPath(new Path2D(piece.d), { e: piece.x, f: piece.y });
      return path;
    });
    context.globalCompositeOperation = mode;
    pieces.forEach((piece, n) => {
      if (!piece.opacity || piece.fill === 'none') return;
      context.globalAlpha = piece.opacity;
      setColor(context, 'fillStyle', piece.fill);
      context.fill(outlines[n]!);
    });
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 1;
    context.lineWidth = drawing.lineWidth;
    pieces.forEach((piece, n) => {
      if (!piece.stroke || piece.stroke === 'none') return;
      setColor(context, 'strokeStyle', piece.stroke);
      context.stroke(outlines[n]!);
    });
    context.restore();
  });

  if (drawing.background) {
    // Last and underneath: the body must not blend with the page color.
    context.globalCompositeOperation = 'destination-over';
    setColor(context, 'fillStyle', drawing.background);
    context.fillRect(0, 0, width, height);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('[MuscleMap] The browser could not create the PNG'));
    }, 'image/png');
  });
}
