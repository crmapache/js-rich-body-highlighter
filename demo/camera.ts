import { PX2MM, VIEWBOX_HEIGHT, VIEWBOX_WIDTH, type Crop } from 'js-rich-body-highlighter/lazy';
import { byId } from './ui';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const imageWidth = VIEWBOX_WIDTH / PX2MM;
const imageHeight = VIEWBOX_HEIGHT / PX2MM;
// Source pixel bounds of the package's 'body' preset.
const body = { width: 1045, height: 1996, y: 1030 };
const initial = { x: imageWidth / 2, y: body.y, zoom: 1 };

// Sample the decoded illustration once per switch. The head and ankles need
// narrower pan limits than the shoulders, especially on a portrait screen.
function silhouette(image: SVGImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const widths = new Float32Array(h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      if (pixels[(row * w + col) * 4 + 3]! < 128) continue;
      widths[row] = (Math.abs(col - w / 2) * imageWidth) / w;
      break;
    }
  }
  const first = widths.findIndex(value => value > 0);
  const last =
    widths.length -
    widths
      .slice()
      .reverse()
      .findIndex(value => value > 0);
  // Allow a little breathing room above the head and below the feet.
  const topEdge = Math.max(0, ((first - 2) * imageHeight) / h);
  const bottomEdge = Math.min(imageHeight, ((last + 2) * imageHeight) / h);
  return (center: number, width: number, height: number) => {
    const y = clamp(center, Math.min(initial.y, topEdge + height / 2), bottomEdge - height / 2);
    const top = Math.floor(((y - height / 3) * h) / imageHeight);
    const bottom = Math.ceil(((y + height / 3) * h) / imageHeight);
    const extent = Math.max(...widths.subarray(top, bottom));
    // Keep part of the silhouette in the central band even at the pan limit.
    const dx = Math.max(0, Math.min((imageWidth - width) / 2, extent - width * 0.15));
    return { y, dx };
  };
}

function fingers(touches: TouchList) {
  const a = touches[0]!,
    b = touches[1]!;
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

/** Crop the actual map so that export, hit testing and keyboard navigation follow the visible frame. */
export function setupCamera(draw: (crop: Crop) => void) {
  const port = byId('port');
  const plus = byId<HTMLButtonElement>('plus');
  const minus = byId<HTMLButtonElement>('minus');
  let { x, y, zoom } = initial;
  let limit: ReturnType<typeof silhouette> | undefined;
  let frame = 0;

  function scaleAt(level: number) {
    return Math.min(port.clientWidth / body.width, port.clientHeight / body.height) * level;
  }

  function update() {
    port.classList.toggle('detail', zoom > initial.zoom);
    const scale = scaleAt(zoom);
    const width = Math.min(imageWidth, port.clientWidth / scale);
    const height = Math.min(imageHeight, port.clientHeight / scale);
    y = zoom === 1 ? body.y : clamp(y, height / 2, imageHeight - height / 2);
    const bounds = zoom > 1.15 ? limit?.(y, width, height) : undefined;
    if (bounds) y = bounds.y;
    const dx = bounds?.dx ?? (imageWidth - width) / 2;
    x = zoom === 1 ? initial.x : clamp(x, initial.x - dx, initial.x + dx);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const units = (v: number) => Math.round(v * PX2MM * 10) / 10;
      if (zoom === 1) draw('body');
      else
        draw({
          x: units(x - width / 2),
          y: units(y - height / 2),
          width: units(width),
          height: units(height),
        });
      byId('zoom').textContent = Math.round(zoom * 100) + '%';
      minus.disabled = zoom <= 1;
      plus.disabled = zoom >= 8;
      port.classList.toggle('enlarged', zoom > 1);
    });
  }

  function step(factor: number) {
    if (zoom === 1 && factor > 1) y = 675;
    zoom = clamp(zoom * factor, 1, 8);
    update();
  }

  // The point under the cursor (or the midpoint of the two fingers) stays under it.
  function zoomAt(factor: number, cx: number, cy: number, dx = 0, dy = 0) {
    const r = port.getBoundingClientRect();
    const next = clamp(zoom * factor, 1, 8);
    const scale = scaleAt(zoom);
    const nextScale = scaleAt(next);
    const diff = 1 / scale - 1 / nextScale;
    x += (cx - r.left - r.width / 2) * diff - dx / nextScale;
    y += (cy - r.top - r.height / 2) * diff - dy / nextScale;
    zoom = next;
    update();
  }

  plus.onclick = () => step(1.35);
  minus.onclick = () => step(1 / 1.35);
  byId('fit').onclick = () => step(0);
  byId('plate').addEventListener(
    'keydown',
    event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      if (key === '+' || key === '=') step(1.35);
      else if (key === '-') step(1 / 1.35);
      else if (key === '0') step(0);
      else if ((event.shiftKey || event.target === port) && key.startsWith('Arrow')) {
        const distance = 48 / scaleAt(zoom);
        if (key === 'ArrowUp') y -= distance;
        if (key === 'ArrowDown') y += distance;
        if (key === 'ArrowLeft') x -= distance;
        if (key === 'ArrowRight') x += distance;
        update();
      } else return;
      event.preventDefault();
    },
    true,
  );

  // A scroll that starts on the page remains a scroll as the body passes under the cursor.
  let wheelEnd = 0,
    capture = false;
  port.addEventListener(
    'wheel',
    event => {
      const pinch = event.ctrlKey || event.metaKey;
      const now = performance.now();
      if (now > wheelEnd) {
        capture =
          event.target instanceof Element &&
          event.target.hasAttribute('data-muscle-id') &&
          Math.abs(event.deltaY) > Math.abs(event.deltaX);
      }
      wheelEnd = now + 170;
      if (!pinch && (!capture || (zoom === 1 && event.deltaY > 0) || (zoom === 8 && event.deltaY < 0))) {
        capture = false;
        return;
      }
      event.preventDefault();
      const speed = pinch ? 0.009 : event.deltaMode === 1 ? 0.09 : 0.002;
      zoomAt(Math.exp(-clamp(event.deltaY * speed, -0.42, 0.42)), event.clientX, event.clientY);
    },
    { passive: false },
  );
  window.addEventListener(
    'scroll',
    () => {
      wheelEnd = performance.now() + 160;
      capture = false;
    },
    { passive: true },
  );

  let press: { id: number; px: number; py: number; x: number; y: number } | undefined;
  let moved = false;
  port.addEventListener('pointerdown', event => {
    moved = false;
    if (event.pointerType === 'touch' || event.button !== 0) return;
    press = { id: event.pointerId, px: event.clientX, py: event.clientY, x, y };
  });
  port.addEventListener('pointermove', event => {
    if (press?.id !== event.pointerId) return;
    const dx = event.clientX - press.px,
      dy = event.clientY - press.py;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) port.setPointerCapture(event.pointerId);
    moved = true;
    port.classList.add('panning');
    const scale = scaleAt(zoom);
    x = press.x - dx / scale;
    y = press.y - dy / scale;
    update();
  });
  function release(event: PointerEvent) {
    if (press?.id !== event.pointerId) return;
    press = undefined;
    port.classList.remove('panning');
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  port.addEventListener('lostpointercapture', release);
  port.addEventListener(
    'click',
    event => {
      if (moved && event.detail !== 0) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
    true,
  );

  let pinch: ReturnType<typeof fingers> | undefined;
  port.addEventListener(
    'touchstart',
    event => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      pinch = fingers(event.touches);
      moved = true;
    },
    { passive: false },
  );
  port.addEventListener(
    'touchmove',
    event => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const next = fingers(event.touches);
      zoomAt(next.span / Math.max(pinch.span, 1), pinch.x, pinch.y, next.x - pinch.x, next.y - pinch.y);
      pinch = next;
    },
    { passive: false },
  );
  const endTouch = () => {
    pinch = undefined;
  };
  port.addEventListener('touchend', endTouch);
  port.addEventListener('touchcancel', endTouch);

  // Desktop Safari sends gesture events instead of Ctrl+wheel.
  let lastScale = 1;
  port.addEventListener('gesturestart', event => {
    event.preventDefault();
    lastScale = 1;
  });
  port.addEventListener('gesturechange', event => {
    event.preventDefault();
    if (pinch) return;
    const gesture = event as MouseEvent & { scale: number };
    zoomAt(gesture.scale / lastScale, gesture.clientX, gesture.clientY);
    lastScale = gesture.scale;
  });

  new ResizeObserver(update).observe(port);
  update();
  return {
    fit: () => step(0),
    ready() {
      const image = port.querySelector('image');
      if (image) limit = silhouette(image);
      update();
    },
  };
}
