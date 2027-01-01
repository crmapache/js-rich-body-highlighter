import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { createColorScale } from '../src/core/scale';
import type { MuscleDefinition } from '../src';
import { bodies, hitPoint, read } from './bodies';
import { lazy, muscle, open, squares } from './map';

const previous = '/@fs/' + fileURLToPath(import.meta.resolve('body-highlighter-0.3'));

test.beforeEach(({ page }) => open(page));

for (const gender of ['male', 'female'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`old options draw ${gender} ${theme} bodies exactly like 0.3.0`, async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 320 });
      const shots: Buffer[] = [];
      const hovered: unknown[] = [];
      for (const url of [previous, lazy]) {
        await page.evaluate(async ([url, gender, theme]) => {
          const api: typeof import('../src/lazy') = await import(url);
          // Images and masks arrive one by one, and a repaint of a part shades
          // edges differently from run to run. Paint everything once instead.
          document.body.style.visibility = 'hidden';
          document.body.replaceChildren();
          const maps = api.availableBuilds(gender).flatMap((build) => (['front', 'back'] as const).map((view) => {
            const host = document.body.appendChild(document.createElement('div'));
            host.style.cssText = 'float:left;width:200px;height:300px';
            host.style.background = theme === 'light' ? 'white' : '#10131a';
            return new api.MuscleMap(host, {
              gender, build, view, theme, width: 200,
              highlights: [
                { group: 'quads', intensity: 30 }, { group: 'quads', intensity: 70, color: '#22c55e' },
                { group: 'shoulders', intensity: 140 }, { group: 'lats', intensity: 55, color: 'orange' },
                { group: 'calves', intensity: 20 },
              ],
            });
          }));
          await Promise.all(maps.map((map) => map.ready));
          document.body.style.visibility = '';
        }, [url, gender, theme] as const);
        await page.mouse.move(600, 310);
        shots.push(await sharp(await page.screenshot()).ensureAlpha().raw().toBuffer());
        // A hover repaints a part, so it is compared by the paint of every path.
        await page.mouse.move(91, 78);
        hovered.push(await page.evaluate(() => [...document.querySelectorAll('path')].map((path) => [
          path.dataset.muscleId, path.getAttribute('d'), path.getAttribute('fill'), path.style.opacity,
          path.style.mixBlendMode, path.style.cursor,
        ])));
      }
      expect(shots[0]!.equals(shots[1]!)).toBe(true);
      expect(hovered[1]).toEqual(hovered[0]);
      expect(JSON.stringify(hovered[1])).toContain('"#ff0000","0.35"');
    });
  }
}

test('every bundled mask splits into the halves of the person', async ({ page }) => {
  const names = bodies.flatMap(({ name }) => ['front', 'back'].map((view) => ({ name, view })));
  const source = Object.fromEntries(names.map(({ name, view }) =>
    [`${name}/${view}`, read<MuscleDefinition[]>(`${name}/${view}.json`)]));
  const failures = await page.evaluate(async (source) => {
    const out: string[] = [];
    for (const [name, masks] of Object.entries(source)) {
      const { gender, view } = masks[0]!;
      const build = name.includes('ecto') ? 'ectomorph' : name.includes('endo') ? 'endomorph' : 'mesomorph';
      const map = await window.mount({ gender, view, build, targetBy: 'id-side' });
      const middle = map.element.getBoundingClientRect().left + map.element.getBoundingClientRect().width / 2;
      for (const mask of masks) {
        const half = (side: string) =>
          map.element.querySelector<SVGPathElement>(`[data-muscle-id="${mask.id}"][data-side="${side}"]`)!;
        const [left, right] = [half('left'), half('right')];
        const onScreen = view === 'front' ? [right, left] : [left, right];
        if (onScreen.map((path) => path.getAttribute('d')).join('') !== mask.d) out.push(`${name} ${mask.id}: outline`);
        const [a, b] = onScreen.map((path) => path.getBoundingClientRect());
        if (a!.right > middle + 0.5 || b!.left < middle - 0.5) out.push(`${name} ${mask.id}: wrong side`);
      }
      map.destroy();
    }
    return out;
  }, source);
  expect(Object.values(source).flat()).toHaveLength(198);
  expect(failures).toEqual([]);
});

test('a highlight with a side replaces the general one, even with less, in any order', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const both = { group: 'biceps', intensity: 80, color: '#ff0000' };
    const left = { group: 'biceps', side: 'left' as const, intensity: 20, color: '#0000ff' };
    const read = () => Object.fromEntries([...document.querySelectorAll<SVGPathElement>('[data-muscle-id="biceps"]')]
      .map((path) => [path.dataset.side, [path.getAttribute('fill'), path.style.opacity]]));
    const map = await window.mount({ highlights: [both, left] });
    const first = read();
    map.update({ highlights: [left, both] });
    const second = read();
    map.update({ highlights: [both, { ...left, color: undefined, intensity: 0 }] });
    const zero = read();
    map.update({ highlights: [both] });
    return { first, second, zero, whole: read() };
  });
  const sides = { left: ['#0000ff', '0.2'], right: ['#ff0000', '0.8'] };
  expect(result.first).toEqual(sides);
  expect(result.second).toEqual(sides);
  expect(result.zero).toEqual({ left: ['#ff0000', '0'], right: ['#ff0000', '0.8'] });
  expect(result.whole).toEqual({ both: ['#ff0000', '0.8'] });
});

test('sides of custom masks come from the author and are never guessed', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const mask = { name: 'Arm', group: 'arm', gender: 'male' as const, view: 'front' as const, side: null };
    const d = 'M10 10H40V40H10ZM60 10H90V40H60Z';
    const registry = [
      { ...mask, id: 'plain', d },
      { ...mask, id: 'pair', d, sidePaths: { right: 'M10 10H40V40H10Z', left: 'M60 10H90V40H60Z' } },
      { ...mask, id: 'single', side: 'left' as const, d: 'M60 60H90V90H60Z' },
    ];
    await window.mount({ registry, highlights: [{ group: 'arm', side: 'left', intensity: 60 }] });
    const painted = [...document.querySelectorAll<SVGPathElement>('[data-muscle-id]')]
      .map((path) => [path.dataset.muscleId, path.dataset.side, path.style.opacity]);
    // A recolored copy of a bundled mask is still a pair, an edited one is not.
    const [chest] = await window.api.loadMuscles('male', 'front');
    window.map.update({ registry: [{ ...chest! }, { ...chest!, id: 'edited', d: chest!.d + 'M1 1L2 2Z' }], targetBy: 'id-side' });
    const copies = [...document.querySelectorAll<SVGPathElement>('[data-muscle-id]')]
      .map((path) => [path.dataset.muscleId, path.dataset.side]);
    return { painted, copies };
  });
  expect(result.painted).toEqual([
    ['plain', 'none', '0'], ['pair', 'left', '0.6'], ['pair', 'right', '0'], ['single', 'left', '0.6'],
  ]);
  expect(result.copies).toEqual([['pectoralis', 'left'], ['pectoralis', 'right'], ['edited', 'none']]);
});

test('a color scale blends, steps, clamps and refuses nonsense', () => {
  const even = createColorScale(['#000000', '#ffffff']);
  expect([-5, 0, 50, 100, 140].map(even)).toEqual(['#000000', '#000000', '#808080', '#ffffff', '#ffffff']);
  const sets = createColorScale([[0, '#bde7ff'], [6, '#ffc247'], [12, '#cf203c']]);
  expect([6, 9, 12].map(sets)).toEqual(['#ffc247', '#e77142', '#cf203c']);
  expect(createColorScale(['#f00', '#00f8'])(50)).toBe('#800080c4');
  expect(createColorScale(['red', 'var(--brand)'])(25)).toBe('color-mix(in srgb, var(--brand) 25%, red)');
  const steps = createColorScale(['a', 'b', 'c', 'd'], 'step');
  expect([0, 24, 25, 74, 75, 100].map(steps)).toEqual(['a', 'a', 'b', 'c', 'd', 'd']);
  expect(createColorScale(['#123456'])(70)).toBe('#123456');
  for (const bad of [[], [[5, '#000'], [5, '#fff']], [[Number.NaN, '#000']], [1, 2], ['']]) {
    expect(() => createColorScale(bad as never), JSON.stringify(bad)).toThrow(/MuscleMap/);
  }
});

test('with a scale the intensity picks the color and the paint stays strong', async ({ page }) => {
  await page.evaluate(() => window.mount({
    colorScale: ['#000000', '#ffffff'],
    highlights: [
      { group: 'chest', intensity: 50 }, { group: 'abs', intensity: 0 }, { group: 'quads', intensity: 10, color: '#00ff00' },
    ],
  }));
  await expect(muscle(page, 'pectoralis')).toHaveAttribute('fill', '#808080');
  await expect(muscle(page, 'pectoralis')).toHaveCSS('opacity', '1');
  await expect(muscle(page, 'rectus_abdominis')).toHaveCSS('opacity', '0');
  await expect(muscle(page, 'quadriceps')).toHaveAttribute('fill', '#00ff00');
  await expect(muscle(page, 'quadriceps')).toHaveCSS('opacity', '1');
});

test('outlines follow their order, sit above the blended paint and can be turned off', async ({ page }) => {
  await page.evaluate(() => window.mount({
    outline: '#111111', hoverOutline: '#222222', outlineWidth: 3, selection: 'multiple',
    defaultSelected: [{ group: 'abs' }],
    highlights: [{ group: 'chest', intensity: 40, outline: '#333333' }, { group: 'biceps', intensity: 40, outline: 'none' }],
  }));
  const line = (id: string) => page.evaluate((id) => {
    const d = document.querySelector(`[data-muscle-id="${id}"]`)!.getAttribute('d');
    const found = [...document.querySelectorAll<SVGPathElement>('.mm-outline-layer path')]
      .find((path) => path.getAttribute('d') === d && path.style.opacity !== '0');
    return found ? [found.getAttribute('stroke'), found.getAttribute('stroke-width'), getComputedStyle(found).mixBlendMode] : null;
  }, id);
  expect(await line('quadriceps')).toEqual(['#111111', '3', 'normal']);
  expect(await line('pectoralis')).toEqual(['#333333', '3', 'normal']);
  expect(await line('biceps')).toBeNull();
  expect(await line('rectus_abdominis')).toEqual(['#2563eb', '3', 'normal']);
  const { x, y } = await hitPoint(muscle(page, 'pectoralis'));
  await page.mouse.move(x, y);
  expect(await line('pectoralis')).toEqual(['#222222', '3', 'normal']);
  await page.evaluate(() => window.map.update({ outlineWidth: 0 }));
  expect(await line('quadriceps')).toBeNull();
});

test('both views share one svg, one frame and one failure', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const map = await window.mount({ view: 'both', highlights: [{ group: 'shoulders', intensity: 50 }] });
    const svg = map.element;
    const shown = () => [...svg.querySelectorAll('image')].map((image) => image.getAttribute('href')!.split('/').pop());
    const painted = [...svg.querySelectorAll<SVGPathElement>('path')].filter((path) => path.style.opacity === '0.5');
    const box = svg.getBoundingClientRect();
    const first = {
      shown: shown(), count: svg.querySelectorAll('[data-muscle-id]').length, ratio: box.width / box.height,
      painted: painted.map((path) => path.dataset.view),
    };
    map.update({ gender: 'female' });
    const during = shown();
    await map.ready;
    const after = shown();
    map.update({ theme: 'dark', bodySrc: { back: 'data:image/png;base64,AA==' } });
    const failed = await map.ready.then(() => false, () => true);
    const kept = shown();
    map.update({ theme: 'light', bodySrc: undefined, view: 'back' });
    await map.ready;
    const single = shown();
    map.update({ view: 'both' });
    await map.ready;
    let refused = '';
    try { map.update({ bodySrc: 'one.png' }); } catch (error) { refused = (error as Error).name; }
    return { first, during, after, failed, kept, single, again: shown(), same: svg === map.element, refused };
  });
  const male = ['male-front-light.webp', 'male-back-light.webp'];
  const female = ['female-front-light.webp', 'female-back-light.webp'];
  expect(result.first).toMatchObject({ shown: male, count: 33, painted: ['front', 'back'] });
  expect(result.first.ratio).toBeCloseTo(2730 / 2048, 2);
  expect(result).toMatchObject({
    during: male, after: female, failed: true, kept: female, single: [female[1]], again: female, same: true, refused: 'TypeError',
  });
});

test('a crop changes the frame, hides the rest from the pointer and mirrors a pair', async ({ page }) => {
  const viewBox = () => page.evaluate(() => window.map.element.getAttribute('viewBox')!.split(' ').map(Number));
  const px = 25.4 / 96;
  await page.evaluate(() => window.mount({ crop: 'upper' }));
  const [, , width, height] = await viewBox();
  expect([width! / px, height! / px].map(Math.round)).toEqual([1045, 1024]);
  expect(await page.evaluate(() => {
    // The calves are below the frame: no pointer, no keyboard.
    const box = document.querySelector('[data-muscle-id="calves"]')!.getBoundingClientRect();
    const under = document.elementFromPoint(box.left + box.width / 4, Math.min(box.top + 5, innerHeight - 1));
    return { hit: under?.getAttribute('data-muscle-id') ?? null, listed: window.map.getTargets().some((t) => t.target.id === 'calves') };
  })).toEqual({ hit: null, listed: false });

  const shoulder = await page.evaluate(async () => {
    window.map.update({ view: 'both', crop: [{ group: 'shoulders', side: 'left' }], targetBy: 'group-side' });
    await window.map.ready;
    const svg = window.map.element.getBoundingClientRect();
    return ['front', 'back'].map((view, i) => {
      const box = document.querySelector(`[data-view="${view}"][data-muscle-group="shoulders"][data-side="left"]`)!.getBoundingClientRect();
      const pane = { left: svg.left + i * svg.width / 2, right: svg.left + (i + 1) * svg.width / 2 };
      return box.left >= pane.left - 1 && box.right <= pane.right + 1 && box.width > svg.width / 5;
    });
  });
  expect(shoulder).toEqual([true, true]);

  await page.evaluate(() => window.map.update({ view: 'front', crop: [{ group: 'lower_back' }] }));
  await page.evaluate(() => window.map.ready);
  expect((await viewBox()).map(Math.round)).toEqual([0, 0, 361, 542]);
  await page.evaluate(() => window.map.update({ crop: { x: 300, y: 500, width: 200, height: 200 } }));
  expect((await viewBox()).map(Math.round)).toEqual([0, 0, 61, 42]);
  await page.evaluate(() => window.map.update({ crop: undefined }));
  expect(await page.locator('clipPath').count()).toBe(0);
});

test('theme auto follows the system and stops when switched off', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => window.mount({ theme: 'auto' }));
  const image = page.locator('image');
  await expect(image).toHaveAttribute('href', /male-front-dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(image).toHaveAttribute('href', /male-front-light/);
  await page.evaluate(() => window.map.update({ theme: 'light' }));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => window.map.ready);
  await expect(image).toHaveAttribute('href', /male-front-light/);
});

test('changes fade unless the system asks for less motion', async ({ page }) => {
  await page.evaluate(() => window.mount({ transitionDuration: 400, highlights: [{ group: 'chest', intensity: 100, color: '#00ff00' }] }));
  const chest = muscle(page, 'pectoralis');
  await expect(chest).toHaveCSS('opacity', '1');
  const halfway = await page.evaluate(async () => {
    window.map.update({ highlights: [] });
    const path = document.querySelector<SVGPathElement>('[data-muscle-id="pectoralis"]')!;
    await new Promise((resolve) => setTimeout(resolve, 120));
    return { opacity: Number(getComputedStyle(path).opacity), fill: path.getAttribute('fill') };
  });
  expect(halfway.opacity).toBeGreaterThan(0);
  expect(halfway.opacity).toBeLessThan(1);
  expect(halfway.fill).toBe('#00ff00');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => window.map.update({ highlights: [{ group: 'chest', intensity: 60 }] }));
  expect(await chest.evaluate((path) => getComputedStyle(path).opacity)).toBe('0.6');
});

test('a refused update changes nothing', async ({ page }) => {
  const names = await page.evaluate(async () => {
    const map = await window.mount({ highlights: [{ group: 'chest', intensity: 50 }] });
    const before = map.element.outerHTML;
    const bad: Record<string, unknown>[] = [
      { view: 'side' }, { theme: 'sepia' }, { build: 'giant' }, { selection: 'many' }, { targetBy: 'muscle' },
      { selected: null }, { disabledTargets: 'chest' }, { outlineWidth: -1 }, { transitionDuration: Number.NaN },
      { selectedIntensity: Number.NaN }, { colorScale: [] }, { crop: 'head' }, { crop: { x: 0, y: 0, width: 0, height: 5 } },
      { crop: { x: 1 } }, { registry: {} }, { registry: [{ id: 'a', sidePaths: { left: 'M0 0Z' } }] },
    ];
    return bad.map((options) => {
      try {
        map.update({ highlights: [], ...options } as never);
        return `accepted ${JSON.stringify(options)}`;
      } catch (error) {
        return map.element.outerHTML === before ? (error as Error).name : 'changed';
      }
    });
  });
  expect(names.filter((name) => !/^(Range|Type)Error$/.test(name))).toEqual([]);
});

test('classes, sizes, labels and a viewBox set from outside survive updates', async ({ page }) => {
  const kept = await page.evaluate(async () => {
    const map = await window.mount();
    const svg = map.element;
    svg.classList.add('mine');
    svg.style.width = '123px';
    svg.setAttribute('aria-label', 'My map');
    svg.setAttribute('viewBox', '0 0 100 100');
    map.update({ highlights: [{ group: 'abs', intensity: 10 }] });
    map.update({ view: 'back' });
    await map.ready;
    return [svg.getAttribute('class'), svg.style.width, svg.getAttribute('aria-label'), svg.getAttribute('viewBox')];
  });
  expect(kept).toEqual(['mine', '123px', 'My map', '0 0 100 100']);
});

test('editing the registry in place counts after an update, equal copies do not reload', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const masks = (await window.api.loadMuscles('male', 'front')).map((mask) => ({ ...mask }));
    let ready = 0;
    const map = await window.mount({ registry: masks, onReady: () => { ready++; } });
    await Promise.resolve();
    map.update({ registry: masks.map((mask) => ({ ...mask })) });
    await new Promise((resolve) => setTimeout(resolve));
    const equal = ready;
    map.update({ registry: masks });
    masks[0]!.d = 'M1 1L2 1L2 2Z';
    map.update({});
    await new Promise((resolve) => setTimeout(resolve));
    return { equal, ready, d: map.element.querySelector('path')!.getAttribute('d') };
  });
  expect(result).toEqual({ equal: 1, ready: 2, d: 'M1 1L2 1L2 2Z' });
});

test('a map already loading alone waits for the pair it joins', async ({ page }) => {
  await page.route('**/male-back-dark.webp', (route) => route.abort());
  const result = await page.evaluate(async () => {
    const [front, back] = [await window.mount({ view: 'front' }), await window.mount({ view: 'back' })];
    const errors: string[] = [];
    document.addEventListener('musclemaperror', () => errors.push('event'));
    front.update({ theme: 'dark' });
    window.api.MuscleMap.updateTogether([front, back], { theme: 'dark', onMapError: () => errors.push('handler') });
    const settled = await Promise.allSettled([front.ready, back.ready]);
    return {
      settled: settled.map((r) => r.status), errors: errors.sort(),
      shown: [...document.querySelectorAll('image')].map((image) => image.getAttribute('href')!.split('/').pop()),
    };
  });
  expect(result).toEqual({
    settled: ['rejected', 'rejected'], errors: ['event', 'event', 'handler', 'handler'],
    shown: ['male-front-light.webp', 'male-back-light.webp'],
  });
});

test('handlers that change a pair in the middle of a pair update win as a whole', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const result = await page.evaluate(async () => {
    const hosts = [0, 1].map(() => document.body.appendChild(document.createElement('div')));
    const maps = [await window.mount({ view: 'front' }, hosts[0]), await window.mount({ view: 'back' }, hosts[1])];
    const hover = () => maps[0]!.element.querySelector('path')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    const shown = () => [...document.querySelectorAll('image')].map((image) => image.getAttribute('href')!.split('/').pop());
    maps[0]!.update({ onMuscleLeave: () => window.api.MuscleMap.updateTogether(maps, { gender: 'female', theme: 'dark' }) });
    hover();
    window.api.MuscleMap.updateTogether(maps, { interactive: false, theme: 'light', build: 'ectomorph' });
    await Promise.all(maps.map((map) => map.ready));
    const pair = shown();

    let listeners = 0;
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = original(query);
      const { addEventListener, removeEventListener } = list;
      list.addEventListener = (...args: never[]) => { listeners++; (addEventListener as (...a: never[]) => void).apply(list, args); };
      list.removeEventListener = (...args: never[]) => { listeners--; (removeEventListener as (...a: never[]) => void).apply(list, args); };
      return list;
    };
    maps[0]!.update({ interactive: true, onMuscleLeave: () => maps[1]!.destroy() });
    hover();
    window.api.MuscleMap.updateTogether(maps, { interactive: false, theme: 'auto' });
    const during = listeners;
    maps[0]!.destroy();
    return { pair, during, after: listeners, svgs: document.querySelectorAll('svg').length };
  });
  expect(result).toEqual({
    pair: ['female-front-ecto-dark.webp', 'female-back-ecto-dark.webp'], during: 1, after: 0, svgs: 0,
  });
});

test('a pair that fails on its first load shows nothing rather than half of itself', async ({ page }) => {
  await page.route('**/male-back-light.webp', (route) => route.abort());
  const result = await page.evaluate(async () => {
    const map = new window.api.MuscleMap(document.body, { view: 'both', width: 360 });
    const failed = await map.ready.then(() => false, () => true);
    const hrefs = [...document.querySelectorAll('image')].map((image) => image.getAttribute('href'));
    map.update({ view: 'front' });
    await map.ready;
    return { failed, hrefs, after: map.getTargets().length };
  });
  expect(result).toEqual({ failed: true, hrefs: [null, null], after: 17 });
});

test('a mistake in a label, a tooltip or a scale costs that text or color, not the map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const result = await page.evaluate(async () => {
    let ready = 0;
    const map = await window.mount({
      selection: 'multiple', tooltip: () => { throw new Error('tip'); }, colorScale: () => { throw new Error('scale'); },
      highlights: [{ group: 'chest', intensity: 50 }], onReady: () => { ready++; },
      labels: { format: (m) => { if (m.id.endsWith('female')) throw new Error('no locale'); return m.name; } },
    });
    map.update({ gender: 'female' });
    await map.ready;
    await Promise.resolve();
    map.getTargets()[0]!.element.focus();
    return {
      ready, labels: map.getTargets().slice(0, 2).map((t) => t.label), buttons: document.querySelectorAll('[role="button"]').length,
      fill: document.querySelector('[data-muscle-group="chest"]')!.getAttribute('fill'),
    };
  });
  expect(result).toEqual({ ready: 2, labels: ['Neck', 'Chest'], buttons: 17, fill: '#ff0000' });
  // Asked on every render, reported once.
  await expect.poll(() => [...errors].sort()).toEqual(['no locale', 'scale', 'tip']);
});

test('sides belong to an outline, not to its history or its length', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const [chest] = await window.api.loadMuscles('male', 'front');
    const sides = () => [...document.querySelectorAll<SVGPathElement>('[data-muscle-id]')].map((path) => path.dataset.side);
    const map = await window.mount({ registry: [structuredClone(chest!)], targetBy: 'id-side' });
    const clone = sides();
    map.update({ registry: [chest!] });
    const original = sides();
    map.update({ registry: [{ ...chest!, d: chest!.d.replace('M140.6', 'M240.6') }] });
    return { clone, original, edited: sides() };
  });
  expect(result).toEqual({ clone: ['none'], original: ['left', 'right'], edited: ['none'] });
});

test('holes in lists from plain JavaScript are skipped', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const map = await window.mount();
    map.update({ highlights: [null, { group: 'chest', intensity: 40 }], disabledTargets: [null], selected: [null], crop: [null], selection: 'single' } as never);
    map.update({ color: 'green' });
    const path = document.querySelector<SVGPathElement>('[data-muscle-group="chest"]')!;
    return [path.getAttribute('fill'), path.style.opacity];
  });
  expect(result).toEqual(['green', '0.4']);
});

test('handlers see both bodies of a pair in place, and both failures settled', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const hosts = [0, 1].map(() => document.body.appendChild(document.createElement('div')));
    const maps = [await window.mount({ view: 'front' }, hosts[0]), await window.mount({ view: 'back' }, hosts[1])];
    const shown = () => [...document.querySelectorAll('image')].map((image) => image.getAttribute('href')!.split('/').pop());
    const seen: unknown[] = [];
    maps[0]!.update({
      onMuscleLeave: () => {
        seen.push(shown());
        window.api.MuscleMap.updateTogether(maps, { theme: 'dark', bodySrc: { back: 'data:image/png;base64,AA==' } });
      },
      // The other map has failed as well by now, so it can be retried from here.
      onMapError: () => { seen.push(maps.length); window.api.MuscleMap.updateTogether(maps, { bodySrc: undefined, theme: 'light' }); },
    });
    maps[0]!.element.querySelector('path')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    window.api.MuscleMap.updateTogether(maps, { gender: 'female' });
    await Promise.all(maps.map((map) => map.ready));
    await Promise.allSettled(maps.map((map) => map.ready));
    await Promise.allSettled(maps.map((map) => map.ready));
    return { seen, final: shown() };
  });
  const female = ['female-front-light.webp', 'female-back-light.webp'];
  expect(result).toEqual({ seen: [female, 2], final: female });
});

test('a first picture still loading does not stay when the map turns into a pair', async ({ page }) => {
  const hrefs = await page.evaluate(async () => {
    const map = new window.api.MuscleMap(document.body, { width: 360 });
    map.update({ view: 'both', bodySrc: { back: 'data:image/png;base64,AA==' } });
    await map.ready.catch(() => {});
    return [...document.querySelectorAll('image')].map((image) => image.getAttribute('href'));
  });
  expect(hrefs).toEqual([null, null]);
});

test('a failure is reported to the attempt it belongs to', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const hosts = [0, 1].map(() => document.body.appendChild(document.createElement('div')));
    const maps = [await window.mount({ view: 'front' }, hosts[0]), await window.mount({ view: 'back' }, hosts[1])];
    const { updateTogether } = window.api.MuscleMap;
    const broken = { bodySrc: { back: 'data:image/png;base64,AA==' } };
    const log: string[] = [];
    updateTogether(maps, {
      ...broken, theme: 'dark',
      onMapError: () => {
        log.push('old');
        updateTogether(maps, { bodySrc: undefined, onMapError: () => { log.push('new'); } });
      },
    });
    const first = (await Promise.allSettled(maps.map((map) => map.ready))).map((r) => r.status);
    const second = (await Promise.allSettled(maps.map((map) => map.ready))).map((r) => r.status);
    updateTogether(maps, { ...broken, onMapError: () => { log.push('closed'); maps.forEach((map) => map.destroy()); } });
    await Promise.allSettled(maps.map((map) => map.ready));
    return { first, second, log };
  });
  expect(result).toEqual({
    first: ['rejected', 'rejected'], second: ['fulfilled', 'fulfilled'], log: ['old', 'closed'],
  });
});

test('a map destroyed on the way of a click stays silent', async ({ page }) => {
  await page.evaluate((registry) => {
    document.body.addEventListener('click', () => { window.map.destroy(); window.log.push('destroyed'); }, { capture: true });
    return window.mount({
      registry, onMuscleClick: () => { window.log.push('click'); }, onMuscleLeave: () => { window.log.push('leave'); },
    });
  }, squares);
  await page.mouse.click(60, 70);
  expect(await page.evaluate(() => window.log)).toEqual(['leave', 'destroyed']);
});

test('geometry of outlines that are gone is not kept', async ({ page }) => {
  const probes = await page.evaluate(async (url) => {
    const { createMeasure }: typeof import('../src/core/frame') = await import(url);
    let count = 0;
    const append = document.documentElement.append.bind(document.documentElement);
    document.documentElement.append = (...nodes) => { count++; append(...nodes); };
    const measure = createMeasure(document);
    const after = (use: () => void) => { use(); return count; };
    return [
      after(() => { measure.box('M0 0H9V9Z', undefined); measure.box('M0 0H9V9Z', undefined); }),
      after(() => { measure.keep(new Set(['M0 0H9V9Z'])); measure.box('M0 0H9V9Z', undefined); }),
      after(() => { measure.keep(new Set()); measure.box('M0 0H9V9Z', undefined); }),
    ];
  }, '/@fs/' + resolve('src/core/frame.ts'));
  expect(probes).toEqual([1, 1, 2]);
});
