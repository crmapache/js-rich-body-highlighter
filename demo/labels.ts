import type { BodyView, MuscleMap, MuscleTarget } from 'js-rich-body-highlighter/lazy';
import { byId, caption, title } from './ui';
import { levels, sample, type Load } from './workouts';

// Prefer broad, clearly visible muscles in each view. Keep the same callouts while editing.
const priorities = {
  front: [
    'shoulders',
    'chest',
    'biceps',
    'abs',
    'triceps',
    'serratus',
    'obliques',
    'forearms',
    'lats',
    'upper_back',
  ],
  back: ['upper_back', 'shoulders', 'triceps', 'lats', 'biceps', 'forearms', 'lower_back', 'obliques'],
};
const lower = {
  front: ['quads', 'calves', 'adductors', 'hip_flexors', 'tibialis'],
  back: ['glutes', 'calves', 'hamstrings', 'adductors', 'quads'],
};

function callouts(view: BodyView, workout: number) {
  const groups = new Set(sample(workout).map(item => item.group));
  const matches = (name: string) => groups.has(name);
  const torso = priorities[view].filter(matches).slice(0, 4);
  // A narrow mask near the neck can be lower priority but still needs its line above the arms.
  const order = [
    'upper_back',
    'shoulders',
    'chest',
    'biceps',
    'triceps',
    'serratus',
    'lats',
    'abs',
    'obliques',
    'lower_back',
    'forearms',
  ];
  torso.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const legs = lower[view].filter(matches);
  // The hands occupy the space beside the hips, so the labels go above or below them.
  if (legs.length > 2 && !torso.length) {
    const names =
      view === 'front'
        ? ['hip_flexors', 'adductors', 'quads', 'calves']
        : ['glutes', 'adductors', 'hamstrings', 'calves'];
    return names.filter(matches).map((group, index) => ({ group, level: [28, 66, 68, 84][index]! }));
  }
  return [
    ...torso.map((group, index) => ({ group, level: torso.length <= 2 ? 19 : [11, 11, 28, 28][index]! })),
    ...legs.slice(0, 2).map((group, index) => ({ group, level: [66, 82][index]! })),
  ];
}

// Use the center of a square fully inside this half of the mask. A bounding-box
// center can be in the gap between two halves or miss a thin crescent entirely.
function interior(path: SVGPathElement, curve: string, right: boolean) {
  const box = path.getBBox();
  const width = path.dataset.side === 'both' ? box.width / 2 : box.width;
  const left = box.x + (right ? box.width - width : 0);
  const canvas = document.createElement('canvas');
  const scale = 4;
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(box.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.translate(-left, -box.y);
  ctx.fill(new Path2D(curve));
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const row = new Uint16Array(canvas.width + 1);
  let size = 0;
  let point: DOMPoint | undefined;
  for (let y = 1; y <= canvas.height; y++) {
    let diagonal = 0;
    for (let x = 1; x <= canvas.width; x++) {
      const above = row[x]!;
      const alpha = pixels[((y - 1) * canvas.width + x - 1) * 4 + 3]!;
      row[x] = alpha > 200 ? 1 + Math.min(diagonal, above, row[x - 1]!) : 0;
      diagonal = above;
      if (row[x]! > size) {
        size = row[x]!;
        point = new DOMPoint(left + (x - size / 2) / scale, box.y + (y - size / 2) / scale);
      }
    }
  }
  return point;
}

const anchors = new WeakMap<SVGPathElement, { curve: string; right: boolean; point: DOMPoint }>();
function anchor(path: SVGPathElement, right: boolean) {
  const curve = path.getAttribute('d')!;
  let entry = anchors.get(path);
  if (!entry || entry.curve !== curve || entry.right !== right) {
    const point = interior(path, curve, right);
    if (!point) return;
    entry = { curve, right, point };
    anchors.set(path, entry);
  }
  const matrix = path.getScreenCTM();
  return matrix && entry.point.matrixTransform(matrix);
}

export function setupLabels(
  map: MuscleMap,
  workout: () => number,
  intensityOf: (target: MuscleTarget) => Load['intensity'],
  cycle: (target: MuscleTarget) => void,
) {
  const names = byId('names');
  const leaders = document.getElementById('leaders')!;
  const port = byId('port');
  let current = '';

  function draw() {
    if (port.classList.contains('detail')) return;
    // Use the displayed view, which may still be the old one during a slow switch.
    const view = map.element.querySelector<SVGGElement>('.mm-view')?.dataset.view as BodyView | undefined;
    const targets = map.getTargets();
    if (!view || !targets.length) return;
    const key = view + workout();
    if (current !== key) {
      current = key;
      const items = callouts(view, workout());
      names.replaceChildren(
        ...items.map(({ group, level }, index) => {
          const button = document.createElement('button');
          button.dataset.name = group;
          button.dataset.column = String(index % 2);
          button.style.setProperty('--level', level + '%');
          button.append(caption(title(group)), caption('0%'));
          return button;
        }),
      );
    }
    const r = port.getBoundingClientRect();
    const lines: string[] = [];
    for (const button of names.querySelectorAll('button')) {
      const right = button.dataset.column === '1';
      const side = right === (view === 'front') ? 'left' : 'right';
      const entry = targets.find(
        ({ target }) => target.group === button.dataset.name && (!target.side || target.side === side),
      );
      const point = entry && anchor(entry.element, right);
      button.hidden = !point;
      if (!entry || !point) continue;
      const value = intensityOf(entry.target);
      const tier =
        value === levels.primary
          ? 'primary'
          : value === levels.secondary
            ? 'secondary'
            : value
              ? 'tertiary'
              : 'off';
      button.dataset.tier = tier;
      button.lastElementChild!.textContent = value + '%';
      button.setAttribute('aria-label', entry.label + ', ' + value + '%');
      button.onclick = () => cycle(entry.target);
      const b = button.getBoundingClientRect();
      const start = (right ? b.left : b.right) - r.x,
        mid = b.top + b.height / 2 - r.top;
      const x = point.x - r.left,
        y = point.y - r.top;
      const corner = start + (x - start) * 0.4;
      lines.push(`<g data-tier="${tier}" data-group="${entry.target.group}">
        <path d="M${start} ${mid}H${corner}L${x} ${y}"/><circle cx="${x}" cy="${y}" r="3.5"/>
      </g>`);
    }
    leaders.innerHTML = lines.join('');
  }
  void document.fonts.ready.then(draw);
  return draw;
}
